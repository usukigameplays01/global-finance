from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(
    title="Global Finance API",
    description="Global financial intelligence platform",
    version="0.1.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["GET"],
    allow_headers=["*"],
)


@app.get("/")
def root():
    return {
        "project": "Global Finance",
        "version": "0.1.0"
    }


@app.get("/api/v1/health")
def health():
    return {"status": "online"}