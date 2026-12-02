from fastapi import FastAPI, HTTPException, UploadFile, File, Form, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import Optional
import asyncio
import json
import os
import re
from groq import Groq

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
    }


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


app.mount("/", StaticFiles(directory="."), name="static")

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8001))
    uvicorn.run(app, host="0.0.0.0", port=port)

