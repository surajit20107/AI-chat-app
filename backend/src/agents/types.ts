import type {User, Channel, StreamChat} from "stream-chat"

export interface AIAgent {
  user?: User,
  channel: Channel,
  chatClient: StreamChat,
  getLastInteraction: () => Promise<void>,
  init: () => Promise<void>,
  dispose: () => Promise<void>
}

export enum AgentPlatform {
  OPENAI = "openai",
  WRITING_ASSISTANT = "writing_assistant"
}

export interface WritingMessage {
  suggestions?: string[],
  writingTask?: string,
  messageType?: "user_input" | "ai_response" | "system_message"
}
