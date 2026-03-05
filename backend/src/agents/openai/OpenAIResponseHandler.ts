import OpenAI from "openai";
import type { AssistantStream } from "openai/lib/AssistantStream";
import type { StreamChat, Channel, Event, MessageResponse } from "stream-chat";

export class OpenAIResponseHandler {
  private message_text = "";
  private chunk_counter = 0;
  private run_id = "";
  private is_done = false;
  private last_update_time = 0;

  constructor(
    private readonly openai: OpenAI,
    private readonly openaiThread: OpenAI.Beta.Threads.Thread,
    private readonly assistantStream: AssistantStream,
    private readonly chatClient: StreamChat,
    private readonly channel: Channel,
    private readonly message: MessageResponse,
    private readonly onDispose: () => void,
  ) {
    this.chatClient.on("ai_indicator.stop", this.handleStopGenerating);
  }

  run = async () => {
    const { channel_id, message_id } = this.message;
    let isCompleted = false;
    let toolOutputs = [];
    let currentStream: AssistantStream = this.assistantStream;

    try {
      while (!isCompleted) {
        for await (const event of currentStream) {
          this.handleStreamEvent(event);

          if (
            event.event === "thread.run.requires_action" &&
            event.data.required_action?.type === "submit_tool_outputs"
          ) {
            this.run_id = event.data.id;
            await this.channel.sendEvent({
              type: "ai_indicator.update",
              ai_state: "AI_STATE_EXTERNAL_SOURCES",
              channel_id: channel_id as string,
              message_id: message_id as string,
            });

            const toolCalls =
              event.data.required_action.submit_tool_outputs.tool_calls;
            toolOutputs = [];

            for (const toolCall of toolCalls) {
              if (toolCall.function.name === "web_search") {
                try {
                  const args = JSON.parse(toolCall.function.arguments);
                  const searchResults = await this.handleWebSearch(args.query);
                  toolOutputs.push({
                    tool_call_id: toolCall.id,
                    output: searchResults,
                  });
                } catch (error) {
                  console.error(
                    "Error parsing tool arguments or performing web search:",
                    error,
                  );
                  toolOutputs.push({
                    tool_call_id: toolCall.id,
                    output: JSON.stringify({
                      error: "Failed to call tool",
                    }),
                  });
                }
              }
            }
            break;
          }
          if (event.event === "thread.run.completed") {
            isCompleted = true;
            break;
          }
          if (event.event === "thread.run.failed") {
            isCompleted = true;
            await this.handleError(
              new Error(event.data.last_error?.message ?? "Run failed"),
            );
            break;
          }
        }
        if (isCompleted) {
          break; // exit while loop
        }
        if (toolOutputs.length > 0) {
          currentStream = this.openai.beta.threads.runs.submitToolOutputsStream(
            this.run_id,
            {
              thread_id: this.openaiThread.id,
              tool_outputs: toolOutputs,
            },
          );
          toolOutputs = []; // reset tool outputs
        }
      }
    } catch (error) {
      console.error("An error occured during the run", error);
      await this.handleError(error as Error);
    } finally {
      await this.dispose();
    }
  };

  dispose = async () => {
    if (this.is_done) return;
    this.is_done = true;
    this.chatClient.off("ai_indicator.stop", this.handleStopGenerating);
    this.onDispose();
  };

  private handleStopGenerating = async (event: Event) => {
    if (this.is_done || event.message_id !== this.message.id) {
      return;
    }

    console.log("Stopping generation for message", this.message.id);

    if (!this.openai || !this.openaiThread || !this.run_id) {
      console.log("No OpenAI client or thread or run_id found");
      return;
    }

    try {
      await this.openai.beta.threads.runs.cancel(
        this.openaiThread.id,
        this.run_id,
      );
    } catch (error) {
      console.error("Error stopping generation", error);
    }

    await this.channel.sendEvent({
      type: "ai_indicator.clear",
      channel_id: this.channel.id,
      message_id: this.message.id,
    });
    await this.dispose();
  };

  private handleStreamEvent = (
    event: OpenAI.Beta.Assistants.AssistantStreamEvent,
  ) => {
    const { channel_id, message_id } = this.message;
    if (event.event === "thread.run.created") {
      this.run_id = event.data.id;
    } else if (event.event === "thread.message.delta") {
      const textDelta = event.data.delta.content?.[0];
      if (textDelta?.type === "text" && textDelta.text) {
        this.message_text += textDelta.text.value || "";
        const now = Date.now();
        if (now - this.last_update_time > 1000) {
          this.chatClient.partialUpdateMessage(String(message_id), {
            set: {
              text: this.message_text,
            },
          });
          this.last_update_time = now;
        }
        this.chunk_counter += 1;
      }
    } else if (event.event === "thread.message.completed") {
      this.chatClient.partialUpdateMessage(String(message_id), {
        set: {
          text:
            event.data.content[0].type === "text"
              ? event.data.content[0].text.value
              : this.message_text,
        },
      });
      this.channel.sendEvent({
        type: "ai_indicator.clear",
        channel_id: channel_id as string,
        message_id: message_id as string,
      });
    } else if (event.event === "thread.run.step.created") {
      if (event.data.step_details.type === "message_creation") {
        this.channel.sendEvent({
          type: "ai_indicator.update",
          ai_state: "AI_STATE_GENERATING",
          channel_id: channel_id as string,
          message_id: message_id as string,
        });
      }
    }
  };

  private handleError = async (error: Error) => {
    if (this.is_done) return;

    await this.channel.sendEvent({
      type: "ai_indicator.update",
      ai_state: "AI_STATE_ERROR",
      channel_id: this.message.channel_id as string,
      message_id: this.message.message_id as string,
    });

    await this.chatClient.partialUpdateMessage(this.message.id, {
      set: {
        text: error.message ?? "Error generating the message",
        message: error.toString(),
      },
    });
    await this.dispose();
  };

  private handleWebSearch = async (query: string) => {
    const tavily_api_key = process.env.TAVILY_API_KEY;

    if (!tavily_api_key) {
      return JSON.stringify({
        error: "Web search is not available. Tavily api key not configured",
      });
    }

    console.log(`performing web search for query: ${query}`);

    try {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tavily_api_key}`,
        },
        body: JSON.stringify({
          query: query,
          search_depth: "advanced",
          include_answer: true,
          max_results: 5,
          include_raw_content: false,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error(
          `Tavily search failed for query: ${query} with error: ${errorText}`,
        );
        return JSON.stringify({
          error: `search failed with status ${response.status}`,
          details: errorText,
        });
      }

      const data = await response.json();
      console.log(`Tavily search successful for query: ${query}`);

      return JSON.stringify(data);
    } catch (error) {
      console.error(
        `A exception occurred during web search for ${query}`,
        error,
      );
      return JSON.stringify({
        error: "An exception occurred during the web search",
        message: error instanceof Error ? error?.message : "unknown error",
      });
    }
  };
}
