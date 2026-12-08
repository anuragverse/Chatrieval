# Chatrieval

Ask questions about your documents and get answers with citations you can check against the original text.

Add PDF, Word, Markdown or text files, a web page, or a whole website. Chatrieval finds the passages that match your question and answers from them only.

## Features

- Sources: PDF, DOCX, TXT, Markdown, public web pages, and same-site import of up to 20 linked pages
- Hybrid search: FAISS (meaning) and BM25 (keywords), with an optional reranker
- Streamed answers with numbered citations that open the source passage
- Follow-up questions, and concise, balanced or detailed answer lengths
- Chat history saved in the browser, with rename and Markdown export
- Dark and light themes, and a mobile layout

## How it works

```text
React + Vite  --REST + SSE-->  FastAPI
                                 |
   file / URL --> text --> chunks --> MiniLM embeddings --> FAISS + BM25
                                 |
   question --> hybrid search --> Groq (gpt-oss) --> streamed answer + citations
```

Embeddings and search run on your machine. Only the question and the matching passages are sent to Groq, which writes the answer.

## Run locally

You need Python 3.10+, Node.js 20.19+ and a [Groq API key](https://console.groq.com/keys).

**Backend**

```bash
cd backend
python -m venv venv
venv\Scripts\activate          # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env           # Windows: copy .env.example .env
```

Put your key in `backend/.env`:

```text
GROQ_API_KEY=your_groq_api_key
```

```bash
uvicorn main:app --reload
```

**Frontend** (in a second terminal)

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

## Configuration

Everything is set through environment variables in `backend/.env`. The required one is `GROQ_API_KEY`. `backend/.env.example` lists the optional ones: models, upload and page limits, rate limits, session expiry and the reranker.

## Tests

```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest
cd frontend && npm test
```

