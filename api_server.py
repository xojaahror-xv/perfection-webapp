from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy.orm import Session
from typing import Any, List, Optional
import asyncio
import base64
import datetime
import hashlib
import hmac
import json
import os
import re
import time
from groq import Groq

from database import Base, SessionLocal, SQLALCHEMY_DATABASE_URL, engine, get_db
from models import (
    GrammarTopic,
    ListeningTest,
    PhraseItem,
    ReadingTest,
    Student,
    VideoLesson,
    WritingTask,
)

app = FastAPI(title="Perfection English School API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

TEXT_MODEL_CANDIDATES = [
    os.environ.get("GROQ_TEXT_MODEL", "").strip(),
    "openai/gpt-oss-120b",
    "meta-llama/llama-4-scout-17b-16e-instruct",
    "openai/gpt-oss-20b",
    "llama-3.3-70b-versatile",
]

VISION_MODEL_CANDIDATES = [
    os.environ.get("GROQ_VISION_MODEL", "").strip(),
    "meta-llama/llama-4-scout-17b-16e-instruct",
    "meta-llama/llama-4-maverick-17b-128e-instruct",
]

ALLOWED_ADMINS = [
    e.strip().lower()
       for e in os.environ.get("ADMIN_EMAILS", "xojaahror06@gmail.com").split(",")
    if e.strip()
]
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "perfection2026")
ADMIN_SECRET = (os.environ.get("ADMIN_SECRET") or ADMIN_PASSWORD + "_perfection_jwt_secret").encode("utf-8")


def _sign_admin_token(email: str, ttl_seconds: int = 7 * 24 * 3600) -> str:
    payload = json.dumps({"email": email, "exp": int(time.time()) + ttl_seconds}).encode("utf-8")
    b64 = base64.urlsafe_b64encode(payload).decode("ascii").rstrip("=")
    sig = hmac.new(ADMIN_SECRET, b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def _verify_admin_token(token: str) -> Optional[str]:
    if not token or "." not in token:
        return None
    try:
        b64, sig = token.split(".", 1)
        expected_sig = hmac.new(ADMIN_SECRET, b64.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        padded = b64 + "=" * (-len(b64) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        if int(data.get("exp", 0)) < int(time.time()):
            return None
        email = (data.get("email") or "").lower()
        return email if email in ALLOWED_ADMINS else None
    except Exception:
        return None


def require_admin(authorization: Optional[str] = Header(default=None)) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Admin avtorizatsiyasi talab qilinadi.")
    token = authorization.split(" ", 1)[1].strip()
    email = _verify_admin_token(token)
    if not email:
        raise HTTPException(status_code=401, detail="Admin sessiyasi yaroqsiz yoki muddati tugagan.")
    return email


DEFAULT_PHRASES = [
    {"en": "Hello / Hi", "uz": "Salom"},
    {"en": "Good morning", "uz": "Xayrli tong"},
    {"en": "Good evening", "uz": "Xayrli kech"},
    {"en": "How are you?", "uz": "Qandaysiz?"},
    {"en": "I'm fine, thank you", "uz": "Men yaxshiman, rahmat"},
    {"en": "What is your name?", "uz": "Ismingiz nima?"},
    {"en": "My name is...", "uz": "Mening ismim..."},
    {"en": "Nice to meet you", "uz": "Tanishganimdan xursandman"},
    {"en": "Please", "uz": "Iltimos"},
    {"en": "Thank you very much", "uz": "Katta rahmat"},
    {"en": "You're welcome", "uz": "Arzimaydi"},
    {"en": "Excuse me", "uz": "Kechirasiz (e'tibor qaratish uchun)"},
    {"en": "I'm sorry", "uz": "Kechirasiz (uzr so'rash)"},
    {"en": "I don't understand", "uz": "Men tushunmadim"},
    {"en": "Could you repeat that?", "uz": "Qaytarib yubora olasizmi?"},
    {"en": "Do you speak English?", "uz": "Inglizcha gapirasizmi?"},
    {"en": "How much is this?", "uz": "Bu qancha turadi?"},
    {"en": "Where is the bathroom?", "uz": "Hojatxona qayerda?"},
    {"en": "Help!", "uz": "Yordam bering!"},
    {"en": "Goodbye", "uz": "Xayr"},
]

DEFAULT_GRAMMAR = [
    {"topic": "Noun (Ot)", "desc": "Shaxs, narsa, joy yoki g'oyani bildiradi. Masalan: dog, city, beauty."},
    {"topic": "Pronoun (Olmosh)", "desc": "Otning o'rnida ishlatiladi. Masalan: he, she, it, they."},
    {"topic": "Verb (Fe'l)", "desc": "Harakat yoki holatni bildiradi. Masalan: run, is, jump."},
    {"topic": "Adjective (Sifat)", "desc": "Otni tasvirlaydi. Masalan: big, red, beautiful."},
    {"topic": "Present Simple", "desc": "Doimiy va odatiy harakatlar uchun. (I work every day)"},
    {"topic": "Present Continuous", "desc": "Ayni paytda sodir bo'layotgan harakatlar. (I am working now)"},
    {"topic": "Past Simple", "desc": "O'tgan zamondagi tugallangan harakatlar. (I worked yesterday)"},
    {"topic": "Future Simple", "desc": "Kelajakdagi maqsad va harakatlar. (I will work tomorrow)"},
    {"topic": "Articles (a/an/the)", "desc": "Otlar oldida qo'llaniluvchi artikllar. Birlik otlar uchun 'a/an', aniq narsalar uchun 'the'."},
    {"topic": "Prepositions (Predloglar)", "desc": "O'rin-joy yoki vaqtni ko'rsatadi. Masalan: in, on, at, under."},
]

DEFAULT_WRITING_TASKS = [
    {
        "level": "IELTS Task 2",
        "id": 1,
        "title": "Online Education vs Traditional Classrooms",
        "prompt": "Some people believe that online education is more effective than traditional classroom learning, while others disagree. Discuss both views and give your opinion.",
    },
    {
        "level": "IELTS Task 1",
        "id": 1,
        "title": "Bar Chart of Global Energy Consumption",
        "prompt": "The chart below shows the consumption of energy from different sources in several countries in 2025. Summarise the information by selecting and reporting the main features, and make comparisons where relevant.",
    },
    {
        "level": "CEFR Part 1.1",
        "id": 1,
        "title": "Letter to a Friend",
        "prompt": "Write a letter to your friend telling them about a book you read recently. Explain why you enjoyed it and why they should read it too.",
    },
]

DEFAULT_VIDEO_LESSONS = [
    {
        "level": "Grammar",
        "order": 1,
        "title": "Ingliz tilida zamonlarni o'rganishni oson usuli",
        "videoUrl": "https://www.youtube.com/embed/H9zjZeJ4f_w",
        "description": "Zamonlarni tez va oson o'rganish uchun English Focus maxsus darsi.",
    },
    {
        "level": "Grammar",
        "order": 2,
        "title": "Present Simple Zamoni",
        "videoUrl": "https://www.youtube.com/embed/iNU-Qra30Fs",
        "description": "Hozirgi oddiy zamon qoidalari va ishlatilish o'rinlari.",
    },
    {
        "level": "Grammar",
        "order": 3,
        "title": "Present Continuous Zamoni",
        "videoUrl": "https://www.youtube.com/embed/EpjMXY04GJU",
        "description": "Hozirgi davomiy zamonni English Focus bilan o'rganing.",
    },
    {
        "level": "Grammar",
        "order": 4,
        "title": "Past Simple Zamoni",
        "videoUrl": "https://www.youtube.com/embed/T7g8r8Jxa3w",
        "description": "O'tgan zamon haqida batafsil ma'lumot va misollar.",
    },
    {
        "level": "Grammar",
        "order": 5,
        "title": "Present Perfect Zamoni",
        "videoUrl": "https://www.youtube.com/embed/8A-IouiJJ-g",
        "description": "Present Perfect qachon va qanday ishlatilishi haqida.",
    },
]


def _seed_empty_tables(db: Session) -> dict:
    counts = {"reading": 0, "listening": 0, "phrases": 0, "grammar": 0, "writing": 0, "videos": 0}
    tests_json_path = os.path.join(os.path.dirname(__file__), "tests.json")
    test_data = {}
    if os.path.exists(tests_json_path):
        try:
            with open(tests_json_path, encoding="utf-8") as f:
                test_data = json.load(f)
        except Exception as e:
            print(f"Failed to read tests.json during seed: {e}")

    if db.query(ReadingTest).count() == 0:
        for level, tests in (test_data.get("reading") or {}).items():
            for t in tests:
                db.add(ReadingTest(
                    level=level,
                    test_id=int(t.get("id", 1)),
                    title=t.get("title", ""),
                    content=t.get("content", ""),
                    questions=t.get("questions", []),
                ))
                counts["reading"] += 1

    if db.query(ListeningTest).count() == 0:
        for level, tests in (test_data.get("listening") or {}).items():
            for t in tests:
                db.add(ListeningTest(
                    level=level,
                    test_id=int(t.get("id", 1)),
                    title=t.get("title", ""),
                    youtube_id=t.get("youtube_id", ""),
                    questions=t.get("questions", []),
                ))
                counts["listening"] += 1

    if db.query(PhraseItem).count() == 0:
        for p in DEFAULT_PHRASES:
            db.add(PhraseItem(en=p["en"], uz=p["uz"]))
            counts["phrases"] += 1

    if db.query(GrammarTopic).count() == 0:
        for g in DEFAULT_GRAMMAR:
            db.add(GrammarTopic(topic=g["topic"], desc=g["desc"]))
            counts["grammar"] += 1

    if db.query(WritingTask).count() == 0:
        for w in DEFAULT_WRITING_TASKS:
            db.add(WritingTask(
                level=w["level"],
                task_id=int(w["id"]),
                title=w["title"],
                prompt=w["prompt"],
            ))
            counts["writing"] += 1

    if db.query(VideoLesson).count() == 0:
        for v in DEFAULT_VIDEO_LESSONS:
            db.add(VideoLesson(
                level=v["level"],
                order=int(v["order"]),
                title=v["title"],
                video_url=v["videoUrl"],
                description=v["description"],
            ))
            counts["videos"] += 1

    db.commit()
    return counts


@app.on_event("startup")
def on_startup():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        _seed_empty_tables(db)
    finally:
        db.close()


def _extract_json(raw_text: str) -> dict:
    """Parse JSON from an LLM response even if wrapped in markdown fences or prose."""
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        match = re.search(r"\{[\s\S]*\}", cleaned)
        if not match:
            raise
        return json.loads(match.group(0))


def _chat_completion_with_fallback(messages, candidates, temperature: float = 0.2):
    """Try active Groq models in priority order and fall back on 404/decommissioned errors."""
    last_error = None
    seen = set()
    for model_name in candidates:
        if not model_name or model_name in seen:
            continue
        seen.add(model_name)
        try:
            return client.chat.completions.create(
                messages=messages,
                model=model_name,
                temperature=temperature,
            )
        except Exception as err:
            last_error = err
            err_lower = str(err).lower()
            if "model_not_found" in err_lower or "decommissioned" in err_lower or "does not exist" in err_lower:
                print(f"Model {model_name} unavailable, trying next fallback: {err}")
                continue
            raise
    raise last_error


class WritingRequest(BaseModel):
    text: Optional[str] = ""
    task_type: str = "General"
    image_data: Optional[str] = None
    prompt: Optional[str] = ""
    telegram_id: Optional[str] = None  # Foydalanuvchini aniqlash uchun


# Groq API ni sozlash
GROQ_API_KEY = os.environ.get("GROQ_API_KEY")
if GROQ_API_KEY:
    client = Groq(api_key=GROQ_API_KEY)
else:
    client = None


@app.get("/health")
async def health_check():
    return {
        "status": "ok",
        "groq_configured": bool(client),
        "database": "sqlite" if SQLALCHEMY_DATABASE_URL.startswith("sqlite") else "postgresql",
    }


# --- STUDENT & CONTENT API (Firebase o'rniga PostgreSQL / SQLite) ---

class RegisterRequest(BaseModel):
    id: str
    name: str
    full_name: Optional[str] = None
    phone: Optional[str] = ""
    level: Optional[str] = "Beginner"
    username: Optional[str] = ""
    avatar: Optional[str] = ""
    today_str: Optional[str] = None


class UserUpdateRequest(BaseModel):
    name: Optional[str] = None
    full_name: Optional[str] = None
    phone: Optional[str] = None
    level: Optional[str] = None
    avatar: Optional[str] = None
    isPremium: Optional[bool] = None
    completed_lessons: Optional[List[str]] = None


class XPRequest(BaseModel):
    points: int
    reason: Optional[str] = ""


class StreakRequest(BaseModel):
    today_str: Optional[str] = None


def _serialize_student(s: Student) -> dict:
    return {
        "id": s.id,
        "dbId": s.id,
        "name": s.name,
        "full_name": s.full_name,
        "phone": s.phone or "",
        "level": s.level or "Beginner",
        "username": s.username or "",
        "xp": s.xp if s.xp is not None else 0,
        "streak": s.streak if s.streak is not None else 0,
        "last_login_date": s.last_login_date or "",
        "login_history": s.login_history or [],
        "avatar": s.avatar or "",
        "isPremium": bool(s.is_premium),
        "completed_lessons": s.completed_lessons or [],
        "registered_at": s.registered_at or "",
        "joined_at": s.joined_at or "",
    }


@app.post("/api/users/register")
def register_user(req: RegisterRequest, db: Session = Depends(get_db)):
    today_str = req.today_str or datetime.date.today().isoformat()
    now_iso = datetime.datetime.utcnow().isoformat() + "Z"
    full_name = (req.full_name or req.name).strip()
    existing = db.query(Student).filter(Student.id == req.id).first()
    if existing:
        existing.name = req.name.strip() or existing.name
        existing.full_name = full_name or existing.full_name
        if req.phone:
            existing.phone = req.phone
        if req.level:
            existing.level = req.level
        if req.username:
            existing.username = req.username
        if req.avatar and not existing.avatar:
            existing.avatar = req.avatar
        db.commit()
        db.refresh(existing)
        return _serialize_student(existing)

    student = Student(
        id=req.id,
        name=req.name.strip(),
        full_name=full_name,
        phone=req.phone or "",
        level=req.level or "Beginner",
        username=req.username or "",
        xp=50,
        streak=1,
        last_login_date=today_str,
        login_history=[today_str],
        avatar=req.avatar or "",
        is_premium=False,
        completed_lessons=[],
        registered_at=now_iso,
        joined_at=now_iso,
    )
    db.add(student)
    db.commit()
    db.refresh(student)
    return _serialize_student(student)


@app.get("/api/users/{user_id}")
def get_user_profile(user_id: str, db: Session = Depends(get_db)):
    student = db.query(Student).filter(Student.id == user_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Foydalanuvchi topilmadi.")
    return _serialize_student(student)


@app.patch("/api/users/{user_id}")
def update_user_profile(user_id: str, req: UserUpdateRequest, db: Session = Depends(get_db)):
    student = db.query(Student).filter(Student.id == user_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Foydalanuvchi topilmadi.")
    if req.name is not None:
        student.name = req.name.strip() or student.name
    if req.full_name is not None:
        student.full_name = req.full_name.strip() or student.full_name
    if req.phone is not None:
        student.phone = req.phone
    if req.level is not None:
        student.level = req.level
    if req.avatar is not None:
        student.avatar = req.avatar
    if req.isPremium is not None:
        student.is_premium = bool(req.isPremium)
    if req.completed_lessons is not None:
        student.completed_lessons = list(dict.fromkeys(req.completed_lessons))
    db.commit()
    db.refresh(student)
    return _serialize_student(student)


@app.post("/api/users/{user_id}/xp")
def add_user_xp(user_id: str, req: XPRequest, db: Session = Depends(get_db)):
    student = db.query(Student).filter(Student.id == user_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Foydalanuvchi topilmadi.")
    pts = max(0, int(req.points or 0))
    student.xp = (student.xp or 0) + pts
    db.commit()
    db.refresh(student)
    return {"id": student.id, "xp": student.xp}


@app.post("/api/users/{user_id}/streak")
def update_user_streak(user_id: str, req: StreakRequest, db: Session = Depends(get_db)):
    student = db.query(Student).filter(Student.id == user_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Foydalanuvchi topilmadi.")

    today_str = (req.today_str or datetime.date.today().isoformat()).strip()
    try:
        today_dt = datetime.date.fromisoformat(today_str)
    except ValueError:
        today_dt = datetime.date.today()
        today_str = today_dt.isoformat()

    history = list(student.login_history or [])
    last_str = student.last_login_date or ""
    streak = student.streak or 0
    changed = False

    if not last_str:
        streak = 1
        history = [today_str]
        changed = True
    elif last_str != today_str:
        try:
            last_dt = datetime.date.fromisoformat(last_str)
            diff_days = (today_dt - last_dt).days
        except ValueError:
            diff_days = 2
        if diff_days == 1:
            streak += 1
        else:
            streak = 1
        if today_str not in history:
            history.append(today_str)
        changed = True

    if not history and last_str:
        history = [last_str]
        if last_str != today_str:
            history.append(today_str)
        changed = True

    if changed:
        student.streak = streak
        student.last_login_date = today_str
        student.login_history = history
        db.commit()
        db.refresh(student)

    return {
        "id": student.id,
        "streak": student.streak,
        "last_login_date": student.last_login_date,
        "login_history": student.login_history or [],
    }


@app.get("/api/leaderboard")
def get_leaderboard(db: Session = Depends(get_db)):
    students = db.query(Student).order_by(Student.xp.desc()).limit(100).all()
    return [
        {
            "id": s.id,
            "name": s.full_name or s.name or "Unknown",
            "xp": s.xp or 0,
            "avatar": s.avatar or "",
        }
        for s in students
    ]


@app.get("/api/video_lessons")
def list_video_lessons(db: Session = Depends(get_db)):
    rows = db.query(VideoLesson).all()
    return [
        {
            "id": f"vid_{r.db_id}",
            "dbId": str(r.db_id),
            "level": r.level,
            "order": r.order,
            "title": r.title,
            "videoUrl": r.video_url,
            "description": r.description or "",
        }
        for r in rows
    ]


@app.get("/api/tests")
def list_tests(db: Session = Depends(get_db)):
    reading_rows = db.query(ReadingTest).all()
    listening_rows = db.query(ListeningTest).all()
    reading: dict[str, list] = {}
    listening: dict[str, list] = {}

    for r in reading_rows:
        reading.setdefault(r.level, []).append({
            "dbId": str(r.db_id),
            "id": r.test_id,
            "title": r.title,
            "content": r.content,
            "questions": r.questions or [],
        })

    for l in listening_rows:
        listening.setdefault(l.level, []).append({
            "dbId": str(l.db_id),
            "id": l.test_id,
            "title": l.title,
            "youtube_id": l.youtube_id,
            "questions": l.questions or [],
        })

    speaking = {}
    tests_json_path = os.path.join(os.path.dirname(__file__), "tests.json")
    if os.path.exists(tests_json_path):
        try:
            with open(tests_json_path, encoding="utf-8") as f:
                speaking = json.load(f).get("speaking", {})
        except Exception:
            speaking = {}

    return {"reading": reading, "listening": listening, "speaking": speaking}


@app.get("/api/writing_tasks")
def list_writing_tasks(db: Session = Depends(get_db)):
    rows = db.query(WritingTask).all()
    return [
        {
            "id": str(r.db_id),
            "dbId": str(r.db_id),
            "task_id": r.task_id,
            "level": r.level,
            "title": r.title,
            "prompt": r.prompt,
            "image": r.image,
            "attachment": r.attachment,
            "attachment_name": r.attachment_name,
        }
        for r in rows
    ]


@app.get("/api/phrases")
def list_phrases(db: Session = Depends(get_db)):
    rows = db.query(PhraseItem).all()
    return [{"dbId": str(r.db_id), "en": r.en, "uz": r.uz} for r in rows]


@app.get("/api/grammar")
def list_grammar(db: Session = Depends(get_db)):
    rows = db.query(GrammarTopic).all()
    return [{"dbId": str(r.db_id), "topic": r.topic, "desc": r.desc} for r in rows]


# --- ADMIN PANEL API ---

class AdminLoginRequest(BaseModel):
    email: str
    password: str


class ReadingPayload(BaseModel):
    level: str
    id: int
    title: str
    content: str
    questions: List[dict[str, Any]]


class ListeningPayload(BaseModel):
    level: str
    id: int
    title: str
    youtube_id: str
    questions: List[dict[str, Any]]


class WritingPayload(BaseModel):
    level: str
    id: int
    title: str
    prompt: str
    image: Optional[str] = None
    attachment: Optional[str] = None
    attachment_name: Optional[str] = None


class VideoPayload(BaseModel):
    level: str
    order: int
    title: str
    videoUrl: str
    description: Optional[str] = ""


class PhrasePayload(BaseModel):
    en: str
    uz: str


class GrammarPayload(BaseModel):
    topic: str
    desc: str


@app.post("/api/admin/login")
def admin_login(req: AdminLoginRequest):
    email = req.email.strip().lower()
    if email not in ALLOWED_ADMINS or not hmac.compare_digest(req.password, ADMIN_PASSWORD):
        raise HTTPException(status_code=401, detail="Email yoki parol noto'g'ri!")
    return {"token": _sign_admin_token(email), "email": email}


@app.get("/api/admin/me")
def admin_me(email: str = Depends(require_admin)):
    return {"email": email}


@app.post("/api/admin/seed")
def admin_seed(email: str = Depends(require_admin), db: Session = Depends(get_db)):
    return _seed_empty_tables(db)


@app.get("/api/admin/students")
def admin_list_students(email: str = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(Student).order_by(Student.xp.desc()).all()
    return [_serialize_student(s) for s in rows]


@app.delete("/api/admin/students/{user_id}")
def admin_delete_student(user_id: str, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    student = db.query(Student).filter(Student.id == user_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Talaba topilmadi.")
    db.delete(student)
    db.commit()
    return {"deleted": True}


@app.get("/api/admin/reading")
def admin_list_reading(email: str = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(ReadingTest).all()
    return [
        {"dbId": str(r.db_id), "level": r.level, "id": r.test_id, "title": r.title, "content": r.content, "questions": r.questions or []}
        for r in rows
    ]


@app.post("/api/admin/reading")
def admin_create_reading(req: ReadingPayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = ReadingTest(level=req.level, test_id=req.id, title=req.title, content=req.content, questions=req.questions)
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"dbId": str(row.db_id)}


@app.put("/api/admin/reading/{db_id}")
def admin_update_reading(db_id: int, req: ReadingPayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(ReadingTest).filter(ReadingTest.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    row.level, row.test_id, row.title, row.content, row.questions = req.level, req.id, req.title, req.content, req.questions
    db.commit()
    return {"updated": True}


@app.delete("/api/admin/reading/{db_id}")
def admin_delete_reading(db_id: int, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(ReadingTest).filter(ReadingTest.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    db.delete(row)
    db.commit()
    return {"deleted": True}


@app.get("/api/admin/listening")
def admin_list_listening(email: str = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(ListeningTest).all()
    return [
        {"dbId": str(r.db_id), "level": r.level, "id": r.test_id, "title": r.title, "youtube_id": r.youtube_id, "questions": r.questions or []}
        for r in rows
    ]


@app.post("/api/admin/listening")
def admin_create_listening(req: ListeningPayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = ListeningTest(level=req.level, test_id=req.id, title=req.title, youtube_id=req.youtube_id, questions=req.questions)
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"dbId": str(row.db_id)}


@app.put("/api/admin/listening/{db_id}")
def admin_update_listening(db_id: int, req: ListeningPayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(ListeningTest).filter(ListeningTest.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    row.level, row.test_id, row.title, row.youtube_id, row.questions = req.level, req.id, req.title, req.youtube_id, req.questions
    db.commit()
    return {"updated": True}


@app.delete("/api/admin/listening/{db_id}")
def admin_delete_listening(db_id: int, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(ListeningTest).filter(ListeningTest.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    db.delete(row)
    db.commit()
    return {"deleted": True}


@app.get("/api/admin/writing")
def admin_list_writing(email: str = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(WritingTask).all()
    return [
        {
            "dbId": str(r.db_id),
            "level": r.level,
            "id": r.task_id,
            "title": r.title,
            "prompt": r.prompt,
            "image": r.image,
            "attachment": r.attachment,
            "attachment_name": r.attachment_name,
        }
        for r in rows
    ]


@app.post("/api/admin/writing")
def admin_create_writing(req: WritingPayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = WritingTask(
        level=req.level,
        task_id=req.id,
        title=req.title,
        prompt=req.prompt,
        image=req.image,
        attachment=req.attachment,
        attachment_name=req.attachment_name,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"dbId": str(row.db_id)}


@app.put("/api/admin/writing/{db_id}")
def admin_update_writing(db_id: int, req: WritingPayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(WritingTask).filter(WritingTask.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    row.level, row.task_id, row.title, row.prompt = req.level, req.id, req.title, req.prompt
    row.image, row.attachment, row.attachment_name = req.image, req.attachment, req.attachment_name
    db.commit()
    return {"updated": True}


@app.delete("/api/admin/writing/{db_id}")
def admin_delete_writing(db_id: int, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(WritingTask).filter(WritingTask.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    db.delete(row)
    db.commit()
    return {"deleted": True}


@app.get("/api/admin/videos")
def admin_list_videos(email: str = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(VideoLesson).all()
    return [
        {"dbId": str(r.db_id), "level": r.level, "order": r.order, "title": r.title, "videoUrl": r.video_url, "description": r.description or ""}
        for r in rows
    ]


@app.post("/api/admin/videos")
def admin_create_video(req: VideoPayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = VideoLesson(level=req.level, order=req.order, title=req.title, video_url=req.videoUrl, description=req.description or "")
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"dbId": str(row.db_id)}


@app.put("/api/admin/videos/{db_id}")
def admin_update_video(db_id: int, req: VideoPayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(VideoLesson).filter(VideoLesson.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    row.level, row.order, row.title, row.video_url, row.description = req.level, req.order, req.title, req.videoUrl, req.description or ""
    db.commit()
    return {"updated": True}


@app.delete("/api/admin/videos/{db_id}")
def admin_delete_video(db_id: int, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(VideoLesson).filter(VideoLesson.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    db.delete(row)
    db.commit()
    return {"deleted": True}


@app.get("/api/admin/phrases")
def admin_list_phrases(email: str = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(PhraseItem).all()
    return [{"dbId": str(r.db_id), "en": r.en, "uz": r.uz} for r in rows]


@app.post("/api/admin/phrases")
def admin_create_phrase(req: PhrasePayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = PhraseItem(en=req.en, uz=req.uz)
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"dbId": str(row.db_id)}


@app.put("/api/admin/phrases/{db_id}")
def admin_update_phrase(db_id: int, req: PhrasePayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(PhraseItem).filter(PhraseItem.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    row.en, row.uz = req.en, req.uz
    db.commit()
    return {"updated": True}


@app.delete("/api/admin/phrases/{db_id}")
def admin_delete_phrase(db_id: int, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(PhraseItem).filter(PhraseItem.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    db.delete(row)
    db.commit()
    return {"deleted": True}


@app.get("/api/admin/grammar")
def admin_list_grammar(email: str = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(GrammarTopic).all()
    return [{"dbId": str(r.db_id), "topic": r.topic, "desc": r.desc} for r in rows]


@app.post("/api/admin/grammar")
def admin_create_grammar(req: GrammarPayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = GrammarTopic(topic=req.topic, desc=req.desc)
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"dbId": str(row.db_id)}


@app.put("/api/admin/grammar/{db_id}")
def admin_update_grammar(db_id: int, req: GrammarPayload, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(GrammarTopic).filter(GrammarTopic.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    row.topic, row.desc = req.topic, req.desc
    db.commit()
    return {"updated": True}


@app.delete("/api/admin/grammar/{db_id}")
def admin_delete_grammar(db_id: int, email: str = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.query(GrammarTopic).filter(GrammarTopic.db_id == db_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Topilmadi.")
    db.delete(row)
    db.commit()
    return {"deleted": True}


@app.post("/api/check_writing")
async def check_writing(req: WritingRequest):
    if (not req.text or len(req.text.strip()) < 10) and not req.image_data:
        raise HTTPException(status_code=400, detail="Matn yoki rasm yuborilmadi.")

    if not client:
        return {
            "overall_band": "XATO",
            "grammar_feedback": "",
            "vocabulary_feedback": "",
            "coherence_feedback": "",
            "general_feedback": "DIQQAT: GROQ_API_KEY topilmadi! Renderda kalitni to'g'ri qo'yganingizni tekshiring."
        }

    prompt_clause = f"\n    Topshiriq mavzusi (Prompt):\n    \"\"\"{req.prompt}\"\"\"" if req.prompt else ""
    prompt = f"""
    Siz IELTS/CEFR examiner va malakali Ingliz tili o'qituvchisisiz.
    Quyidagi o'quvchi yozgan inshoni tekshiring.
    Vazifa turi: {req.task_type}{prompt_clause}
    Matn:
    \"\"\"{req.text}\"\"\"

    Quyidagi JSON formatda javob qaytaring (hech qanday boshqa so'zlarsiz, faqat JSON formatda):
    {{
        "overall_band": "Masalan: 6.5 yoki B2",
        "grammar_feedback": "Grammatika bo'yicha xatolar va tahlil",
        "vocabulary_feedback": "So'z boyligi bo'yicha maslahatlar",
        "coherence_feedback": "Matn mantiqiyligi bo'yicha izoh",
        "general_feedback": "Umumiy xulosa"
    }}
    Barcha izohlaringiz o'zbek tilida yozilsin.
    """

    try:
        if req.image_data:
            messages = [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": req.image_data
                            }
                        }
                    ]
                }
            ]
            chat_completion = await asyncio.to_thread(
                _chat_completion_with_fallback, messages, VISION_MODEL_CANDIDATES, 0.2
            )
        else:
            messages = [
                {
                    "role": "user",
                    "content": prompt
                }
            ]
            chat_completion = await asyncio.to_thread(
                _chat_completion_with_fallback, messages, TEXT_MODEL_CANDIDATES, 0.2
            )

        response_text = chat_completion.choices[0].message.content or ""
        return _extract_json(response_text)

    except Exception as e:
        error_msg = str(e)
        print(f"Groq API xatoligi: {error_msg}")
        return {
            "overall_band": "XATO",
            "grammar_feedback": "AI xizmati bilan ulanishda xatolik yuz berdi.",
            "vocabulary_feedback": "Sabab:",
            "coherence_feedback": error_msg,
            "general_feedback": f"Groq xatosi: {error_msg}"
        }


@app.post("/api/speak")
async def check_speaking(audio: UploadFile = File(...), target_text: str = Form(...)):
    if not client:
        return {"error": "GROQ API kaliti ulanmagan!"}

    try:
        file_contents = await audio.read()
        filename = audio.filename or "audio.webm"

        def _transcribe():
            return client.audio.transcriptions.create(
                file=(filename, file_contents),
                model="whisper-large-v3-turbo",
                response_format="json",
            )

        try:
            transcription = await asyncio.to_thread(_transcribe)
        except Exception:
            transcription = await asyncio.to_thread(
                lambda: client.audio.transcriptions.create(
                    file=(filename, file_contents),
                    model="whisper-large-v3",
                    response_format="json",
                )
            )

        transcript = transcription.text

        prompt = f"""
        Siz Ingliz tili talaffuzini baholovchi mutaxassissiz.
        O'quvchi quyidagi gapni o'qishi kerak edi:
        "{target_text}"

        O'quvchi aytgan gap (AI eshitgan matn):
        "{transcript}"

        Iltimos, o'quvchining talaffuziga 0 dan 100% gacha baho bering va qisqacha izoh yozing.
        Agar gap umuman o'xshamasa, past foiz bering.
        Javob faqat ushbu JSON formatda bo'lsin:
        {{
            "score": "Masalan: 85%",
            "transcript": {json.dumps(transcript)},
            "feedback": "Talaffuz bo'yicha maslahat yoki maqtov (O'zbek tilida)"
        }}
        """

        chat_completion = await asyncio.to_thread(
            _chat_completion_with_fallback,
            [{"role": "user", "content": prompt}],
            TEXT_MODEL_CANDIDATES,
            0.1,
        )

        res_text = chat_completion.choices[0].message.content or ""
        return _extract_json(res_text)

    except Exception as e:
        return {"error": f"Gapirishni tekshirishda xatolik: {str(e)}"}


@app.post("/api/evaluate_speaking")
async def evaluate_speaking(
    part: str = Form(...),
    topic: str = Form(...),
    questions: str = Form(...),  # JSON list of questions
    audios: list[UploadFile] = File(...)
):
    if not client:
        return {
            "error": "GROQ API kaliti ulanmagan!",
            "overall_score": "N/A",
            "detailed_scores": {"fluency": "0%", "pronunciation": "0%", "vocabulary": "0%", "grammar": "0%"},
            "transcripts": ["API key missing"],
            "feedback": "DIQQAT: Backendda GROQ_API_KEY topilmadi! Ovoz tahlili imkonsiz."
        }

    try:
        questions_list = json.loads(questions)

        async def transcribe_one(audio_file: UploadFile, index: int):
            contents = await audio_file.read()
            filename = audio_file.filename if audio_file.filename else f"part_{part}_q_{index}.webm"

            def _run_whisper(model_id: str):
                return client.audio.transcriptions.create(
                    file=(filename, contents),
                    model=model_id,
                    response_format="json",
                )

            try:
                transcription = await asyncio.to_thread(_run_whisper, "whisper-large-v3-turbo")
            except Exception:
                transcription = await asyncio.to_thread(_run_whisper, "whisper-large-v3")
            return transcription.text

        tasks = [transcribe_one(audio, idx) for idx, audio in enumerate(audios)]
        transcripts = await asyncio.gather(*tasks)

        q_a_pairs_str = ""
        for idx, (q, t) in enumerate(zip(questions_list, transcripts)):
            q_a_pairs_str += f"\nSavol {idx+1}: {q}\nTalaba javobi: \"{t}\"\n"

        prompt = f"""
        Siz CEFR (DTM Multi-level) va IELTS standardlari bo'yicha professional Ingliz tili imtihon oluvchi (examiner) va malakali o'qituvchisiz.
        Talaba quyidagi gapirish imtihoni topshirig'ini bajardi:

        Imtihon qismi (Part): {part}
        Mavzu (Topic): {topic}

        Savollar va talabaning ovozli javoblaridan olingan matnlar (transcripts):
        {q_a_pairs_str}

        Quyidagi mezonlar asosida talabaning nutqini tahlil qiling:
        1. **Fluency & Coherence** (Ravonlik va izchillik): Nutqning ravonligi, to'xtalishlar, takrorlashlar, gaplar o'rtasidagi mantiqiy bog'liqlik.
        2. **Pronunciation** (Talaffuz): So'zlarning to'g'ri talaffuz qilinishi va intonatsiya.
        3. **Lexical Resource** (So'z boyligi): Mavzuga oid so'zlar va iboralar qo'llanishi, so'z takrorlaridan qochish.
        4. **Grammatical Range & Accuracy** (Grammatik boylik va aniqlik): Grammatik xatolar, gaplar tuzilishi (sodda va murakkab gaplar).

        Iltimos, har bir mezon uchun 0 dan 100% gacha bo'lgan foiz ko'rsatkichida baho bering va umumiy natijaviy darajani (masalan, B1, B2, A2, C1) belgilang.

        Barcha tavsiyalaringiz va izohlaringizni **O'zbek tilida** yozing. Izohda talabaning asosiy xatolarini (grammatika, talaffuz) ko'rsating va ularni tuzatish bo'yicha aniq maslahat bering.

        Javobni faqat va faqat quyidagi JSON formatida qaytaring (hech qanday boshqa so'zlarsiz, markdown blocksiz):
        {{
            "overall_score": "Masalan: B1 yoki B2 (baho)",
            "detailed_scores": {{
                "fluency": "Masalan: 75%",
                "pronunciation": "Masalan: 80%",
                "vocabulary": "Masalan: 70%",
                "grammar": "Masalan: 65%"
            }},
            "transcripts": {json.dumps(transcripts)},
            "feedback": "Mavzu bo'yicha umumiy fikr, talabaning yutuq va kamchiliklari, grammatik va talaffuz xatolar tahlili hamda yaxshilash bo'yicha o'zbek tilidagi tavsiyalar."
        }}
        """

        chat_completion = await asyncio.to_thread(
            _chat_completion_with_fallback,
            [{"role": "user", "content": prompt}],
            TEXT_MODEL_CANDIDATES,
            0.15,
        )

        res_text = chat_completion.choices[0].message.content or ""
        return _extract_json(res_text)

    except Exception as e:
        import traceback
        traceback.print_exc()
        return {"error": f"Gapirishni tahlil qilishda xatolik: {str(e)}"}


@app.middleware("http")
async def block_sensitive_files(request: Request, call_next):
    path = request.url.path.lower()
    blocked_exts = (".py", ".db", ".sqlite", ".sqlite3", ".env", ".pyc")
    if path.startswith("/.git") or path.startswith("/__pycache__") or path.endswith(blocked_exts):
        return JSONResponse(status_code=404, content={"detail": "Not found"})
    return await call_next(request)


@app.get("/")
async def read_index():
    return FileResponse("index.html")


@app.get("/admin")
async def read_admin():
    return FileResponse("admin.html")


try:
    from telegram_bot import register_telegram
    register_telegram(app)
except Exception as e:
    print(f"[telegram_bot] Ulanmadi: {e}")
app.mount("/", StaticFiles(directory="."), name="static")

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8001))
    uvicorn.run(app, host="0.0.0.0", port=port)

