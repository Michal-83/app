from fastapi import FastAPI, APIRouter, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional
import uuid
from datetime import datetime, timezone, date
import base64


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


# Define Models
class Recording(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    duration: float  # duration in seconds
    audio_data: str  # base64 encoded MP3 data
    session_date: str  # YYYY-MM-DD format for grouping by night

class RecordingCreate(BaseModel):
    duration: float
    audio_data: str
    session_date: str

class RecordingResponse(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str
    timestamp: datetime
    duration: float
    session_date: str

class RecordingDetail(BaseModel):
    model_config = ConfigDict(extra="ignore")
    
    id: str
    timestamp: datetime
    duration: float
    audio_data: str
    session_date: str

class SessionStats(BaseModel):
    session_date: str
    recording_count: int
    total_duration: float


# Routes
@api_router.get("/")
async def root():
    return {"message": "Sound Recorder API"}

@api_router.post("/recordings", response_model=RecordingResponse)
async def create_recording(input: RecordingCreate):
    recording = Recording(**input.model_dump())
    
    doc = recording.model_dump()
    doc['timestamp'] = doc['timestamp'].isoformat()
    
    await db.recordings.insert_one(doc)
    
    # Return without audio_data to reduce response size
    return RecordingResponse(
        id=recording.id,
        timestamp=recording.timestamp,
        duration=recording.duration,
        session_date=recording.session_date
    )

@api_router.get("/recordings", response_model=List[RecordingResponse])
async def get_recordings(session_date: Optional[str] = None):
    query = {}
    if session_date:
        query['session_date'] = session_date
    
    recordings = await db.recordings.find(query, {"_id": 0, "audio_data": 0}).sort("timestamp", -1).to_list(1000)
    
    for rec in recordings:
        if isinstance(rec['timestamp'], str):
            rec['timestamp'] = datetime.fromisoformat(rec['timestamp'])
    
    return recordings

@api_router.get("/recordings/{recording_id}", response_model=RecordingDetail)
async def get_recording(recording_id: str):
    recording = await db.recordings.find_one({"id": recording_id}, {"_id": 0})
    
    if not recording:
        raise HTTPException(status_code=404, detail="Recording not found")
    
    if isinstance(recording['timestamp'], str):
        recording['timestamp'] = datetime.fromisoformat(recording['timestamp'])
    
    return recording

@api_router.delete("/recordings/{recording_id}")
async def delete_recording(recording_id: str):
    result = await db.recordings.delete_one({"id": recording_id})
    
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Recording not found")
    
    return {"message": "Recording deleted successfully"}

@api_router.get("/stats", response_model=List[SessionStats])
async def get_stats():
    # Aggregate statistics by session_date
    pipeline = [
        {
            "$group": {
                "_id": "$session_date",
                "recording_count": {"$sum": 1},
                "total_duration": {"$sum": "$duration"}
            }
        },
        {
            "$sort": {"_id": -1}
        },
        {
            "$project": {
                "_id": 0,
                "session_date": "$_id",
                "recording_count": 1,
                "total_duration": 1
            }
        }
    ]
    
    stats = await db.recordings.aggregate(pipeline).to_list(100)
    return stats

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()