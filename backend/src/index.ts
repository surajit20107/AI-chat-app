import express from "express";
import cors from "cors";
import "dotenv/config";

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

const port = process.env.PORT || 3000;

app.listen(port, () => {
  console.log(`Server is running on port: ${port}`)
});
