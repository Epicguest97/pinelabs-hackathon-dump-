# Chat Style Replication System

### Markov Graph + Embeddings + RAG + Fine-Tuning

This project builds a system that replicates a person's texting style
using historical chat data.

The system learns patterns from conversation logs and generates
responses that statistically resemble the texting behaviour.

## Architecture

Chat Export JSON → Data Cleaning → Conversation Pair Extraction →\
Markov Conversation Graph + Embedding Index + Fine‑Tuning Dataset →\
User Input → Embedding Search → Graph Candidate Replies → RAG Prompt →
LLM Response

------------------------------------------------------------------------

# Step 1: Dataset Acquisition

Export chat history from the messaging platform as JSON.

Example:

``` json
[
  {"sender": "me", "text": "wyd"},
  {"sender": "her", "text": "nothing lol"}
]
```

------------------------------------------------------------------------

# Step 2: Data Cleaning

Tasks:

-   Remove media messages
-   Remove deleted messages
-   Normalize whitespace
-   Preserve emojis and slang
-   Remove system notifications

Example cleaning:

``` javascript
function cleanText(text){
 return text.replace(/\s+/g," ").trim()
}
```

Important: do NOT normalize spelling.

------------------------------------------------------------------------

# Step 3: Conversation Pair Extraction

Transform chat logs into input → reply pairs.

Example:

User: wyd\
Her: nothing lol

User: bored\
Her: same

Dataset:

User: wyd → Reply: nothing lol\
User: bored → Reply: same

Example extraction:

``` javascript
const pairs=[]
for(let i=0;i<messages.length-1;i++){
 if(messages[i].sender==="user" &&
    messages[i+1].sender==="target"){
   pairs.push({
     user:messages[i].text,
     reply:messages[i+1].text
   })
 }
}
```

------------------------------------------------------------------------

# Step 4: Markov Conversation Graph

Graph nodes represent prompts.

Edges represent replies with probabilities.

Example:

wyd → nothing lol (12)\
wyd → studying 😭 (3)

Representation:

``` json
{
 "wyd":[
  {"reply":"nothing lol","count":12},
  {"reply":"studying 😭","count":3}
 ]
}
```

Probabilities:

nothing lol → 80%\
studying 😭 → 20%

------------------------------------------------------------------------

# Step 5: Multi‑Step Graph

Example conversation:

User: guess what\
Her: what\
User: i passed\
Her: no way 😭

Graph nodes:

\["guess what"\] → "what"

\["guess what","i passed"\] → "no way 😭"

------------------------------------------------------------------------

# Step 6: Embedding Generation

Embeddings convert text to vectors.

Example model:

text-embedding-3-small

Example:

``` javascript
const embedding = await openai.embeddings.create({
 model:"text-embedding-3-small",
 input:message
})
```

------------------------------------------------------------------------

# Step 7: Vector Database

Store embeddings in:

-   FAISS
-   Chroma
-   Pinecone
-   PostgreSQL pgvector

Schema:

id \| message \| embedding

------------------------------------------------------------------------

# Step 8: Retrieval

User message:

what are you doing

Embedding search returns:

wyd\
what you doing\
you busy

------------------------------------------------------------------------

# Step 9: Graph Candidate Replies

Nearest node: "wyd"

Replies:

nothing lol\
studying 😭\
just chilling

------------------------------------------------------------------------

# Step 10: RAG Prompt

Example prompt:

You are texting like Alice.

Typical responses to "wyd": - nothing lol - studying 😭 - just chilling

Conversation examples: User: bored Alice: same

User: guess what Alice: what now

User: what are you doing

------------------------------------------------------------------------

# Step 11: Fine‑Tuning Dataset

Example training format:

``` json
{
 "messages":[
  {"role":"user","content":"wyd"},
  {"role":"assistant","content":"nothing lol"}
 ]
}
```

Fine‑tuning teaches:

-   emoji habits
-   slang
-   punctuation
-   message length

------------------------------------------------------------------------

# Step 12: Combined Pipeline

User Message → Embedding → Vector Search → Graph Replies →\
RAG Context → Fine‑Tuned Model → Response

Example output:

User: what are you doing

Bot: nothing much lol just scrolling

------------------------------------------------------------------------

# Folder Structure

chat-clone/

data/ raw_chat.json cleaned_chat.json pairs.json

graph/ build_graph.js conversation_graph.json

embeddings/ generate_embeddings.js vector_index.db

training/ fine_tune_dataset.jsonl

rag/ retrieval.js prompt_builder.js

inference/ chatbot.js

README.md

------------------------------------------------------------------------

# Improvements

Emotion detection\
Emoji frequency modeling\
Message length distribution\
Conversation window embeddings

------------------------------------------------------------------------

# Summary

The system combines:

Conversation Graph + Embeddings + RAG + Fine‑Tuned LLM

This hybrid model reproduces:

-   texting style
-   slang usage
-   emoji frequency
-   response probability
