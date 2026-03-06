import express from "express";
import cors from "cors";
import "dotenv/config";
import { serverClient } from "./serverClient";
import { createAgent } from "./agents/createAgent";
import { AgentPlatform } from "./agents/types";

const app = express();

app.use(express.json());
app.use(cors({
  origin: "*",
}));

// Store active agents
const activeAgents = new Map();

app.get("/", (_, res) => {
  res.status(200).json({
    message: "Hello from backend",
    data: {
      api: process.env.STREAM_API_KEY,
    }
  })
})

app.post("/token", (req, res) => {
  const { userId } = req.body;
  if (!userId) {
    return res.status(400).json({ message: "userId is required" });
  }
  const token = serverClient.createToken(userId);
  res.status(200).json({ token });
});

app.post("/agent/init", async (req, res) => {
  const { userId, channelId, channelType } = req.body;
  
  if (!userId || !channelId || !channelType) {
    return res.status(400).json({ message: "Missing required parameters" });
  }

  const agentKey = `${channelType}:${channelId}`;
  
  try {
    if (activeAgents.has(agentKey)) {
      await activeAgents.get(agentKey).dispose();
    }

    const agent = await createAgent(
      userId,
      AgentPlatform.OPENAI,
      channelType,
      channelId
    );
    
    await agent.init();
    activeAgents.set(agentKey, agent);
    
    res.status(200).json({ message: "Agent initialized" });
  } catch (error) {
    console.error("Failed to initialize agent:", error);
    res.status(500).json({ message: "Failed to initialize agent", error: (error as Error).message });
  }
});

const port = process.env.PORT || 3000;

app.listen(port, () => {
  console.log(`Server is running on port: ${port}`)
});
