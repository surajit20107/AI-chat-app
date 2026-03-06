import express from "express";
import cors from "cors";
import "dotenv/config";
import { serverClient } from "./serverClient";

const app = express();

app.use(express.json());
app.use(cors({
  origin: "*",
}));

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

const port = process.env.PORT || 3000;

app.listen(port, () => {
  console.log(`Server is running on port: ${port}`)
});
