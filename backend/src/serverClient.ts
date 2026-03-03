import { StreamChat } from "stream-chat";

export const api_key = process.env.STREAM_API_KEY as string;
export const api_secret = process.env.STREAM_API_SECRET as string;

if (!api_key || !api_secret) {
  throw new Error("Missing steam api key or secret");
}

export const serverClient = new StreamChat(api_key, api_secret);
