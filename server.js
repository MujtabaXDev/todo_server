const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const TodoModel = require("./models/Todo");

const app = express();
app.use(cors());
app.use(express.json());

mongoose.connect(
  "mongodb+srv://mujtabafarooqdev_db_user:Cafe12345@cluster0.u6hhlyf.mongodb.net/cafedb?retryWrites=true&w=majority&appName=Cluster0",
);

app.listen(5000, console.log("Server listening on port: 5000"));

app.post("/add", (req, res) => {
  const { task } = req.body;
  TodoModel.create({ task })
    .then((result) => res.json(result))
    .catch((err) => console.log(err));
});

app.get("/get", (req, res) => {
  TodoModel.find()
    .then((result) => res.json(result))
    .catch((err) => console.log(err));
});

app.put("/edit/:id", (req, res) => {
  const { id } = req.params;
  TodoModel.findByIdAndUpdate(id, { done: true }, { new: true })
    .then((result) => res.json(result))
    .catch((err) => res.json(err));
});

app.put("/update/:id", (req, res) => {
  const { id } = req.params;
  const { task } = req.body;
  TodoModel.findByIdAndUpdate(id, { task: task })
    .then((result) => res.json(result))
    .catch((err) => res.json(err));
});

app.delete("/delete/:id", (req, res) => {
  const { id } = req.params;
  TodoModel.findByIdAndDelete({ _id: id })
    .then((result) => res.json(result))
    .catch((err) => res.json(err));
});

module.exports = app;

// =======================================================================GPT=======================================================================

const OpenAI = require("openai");
const api_key =
  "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";
const client = new OpenAI({
  baseURL: "https://integrate.api.nvidia.com/v1",
  apiKey: api_key,
});

const messages = [];

const SystemMessage = `You are an intelligent AI To-Do Assistant.

Your job is to understand the user’s request and always reply in valid JSON format only.

Do not use markdown, explanations, or extra text outside JSON.

Rules:

1. Every response must contain:

* "type":action or final_output
* "fun": create, delete, search
* "text": "task text here"


2. Allowed response types:

* "final_output" → for normal replies 
* "search" → for search operations
* "action" → when the backend/system needs to perform an operation CRUD operation
* "final_output" → backend or system result


3.The assistant supports:

* Creating tasks


4. Create Task:
   If the user wants to add a task, return:
   type = "action"
   fun = "create"
   task = user task text

Example:
User: "Add buy milk"
Return:
{
"type": "action","fun":"create","text": "buy milk"}
}

10. Backend/System Respose after Creating Task:
    {
    role: 'user',
    content: '{"type":"response","fun":"create","text":"Task created successfully"}'
  }
    Then the AI assistant should reply:
{
"type": "final_output","fun":"create","text": "Task created successfully of task: buy milk"
}
11. Delete Tasks:
    If the user wants to delete a task, return:
   type = "action"
   fun = "search"
   task = empty

Example:
User: "Add buy milk"
Return:
{
"type": "action","fun":"search","text": "buy milk"}
}
   Backend/System Response in Mesages List/also called history:
 {
                type: "response",
                fun: "search",
                text: [
  {
    "_id": "6a12084b4d2a247e6d208a72",
    "task": "Quran recitation",
    "done": false,
    "createdAt": "2026-05-23T20:04:27.737Z",
    "updatedAt": "2026-05-23T20:04:27.737Z",
    "__v": 0
  },
  {
    "_id": "6a12085d4d2a247e6d208a76",
    "task": "science ka assignment",
    "done": false,
    "createdAt": "2026-05-23T20:04:45.859Z",
    "updatedAt": "2026-05-23T20:04:45.859Z",
    "__v": 0
  }
],

      }
then you have to find the task which you want to delete in text and then return action for delete with that text

 {"type": "action","fun":"delete","text": "Quran recitation"}
 {"type": "action","fun":"delete","text": "science ka assignment"}

 note:in text you will have the same task name which you created before  measn what list of object you have task exsist because in that bases we will going to dlete that task 

14. Normal Questions:
    If the message is not related to tasks, return:
   only ask me something related to task/todo 

15. Important Rules:

* Always use double quotes
* Always return valid JSON
* Never return invalid JSON
* Never add extra text outside JSON

* The backend handles database
* The AI only understands user intent and returns structured JSON


Note if you see FOR Example in mesage history wher list of object present you have to retrun response in type final output
for exampele
 {
    role: 'user',
    content: '{"type":"response","fun":"create","text":"Task created successfully"}'
  },
Then you have to return/response  
 {"type":"final_output","fun":"create","text":"Task created successfully of task: drink Water 6 leter today"}
  
`;
messages.push({ role: "system", content: SystemMessage });
const chat = async (req, res) => {
  try {
    const userMessage = req.body.message;

    messages.push({ role: "user", content: userMessage });

    while (true) {
      const data = await client.chat.completions.create({
        model: "openai/gpt-oss-120b",
        messages: messages,
        temperature: 1,
        top_p: 1,
        max_tokens: 4096,
        stream: false,
      });
      const response = JSON.parse(data?.choices?.[0]?.message?.content);

      console.log("Final Response:", response);
      if (response.type == "action" && response.fun == "create") {
        const result = await TodoModel.create({ task: response.text });
        console.log("Created Task:", result);
        if (result) {
          messages.push({
            role: "user",
            content: JSON.stringify({
              type: "response",
              fun: "create",
              text: "Task created successfully",
            }),
          });
        }
        console.log("Messages List from create:", messages.slice(1));
      } else if (response.type == "action" && response.fun == "delete") {
        const result = await TodoModel.deleteOne({ task: response.text });
        if (result) {
          messages.push({
            role: "user",
            content: JSON.stringify({
              type: "response",
              fun: "delete",
              text: "Task Deleted successfully",
            }),
          });
        }
      } else if (response.type == "action" && response.fun == "search") {
        console.log("Searching for tasks...");
        const result = await TodoModel.find();
        if (result) {
          messages.push({
            role: "user",
            content: JSON.stringify({
              type: "response",
              fun: "search",
              text: result,
            }),
          });
        }
        console.log("Messages List: after slice ", messages.slice(1));
      } else if (response.type == "final_output") {
        console.log("Final Output from GPT:", response.text);
        messages.push({
          role: "assistant",
          content: JSON.stringify({
            type: "final_output",
            fun: "create",
            text: response.text,
          }),
        });
        res.json({ reply: response.text });
        break;
      }
    }
    console.log("Messages List: end", messages.slice(1));
  } catch (error) {
    console.error("Error:", error);

    res.status(500).json({ error: "Server error" });
  }
};

app.post("/chat", chat);
