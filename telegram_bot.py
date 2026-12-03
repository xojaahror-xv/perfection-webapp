"""Perfection English Telegram boti (webhook rejimida, FastAPI ichida ishlaydi).

Render bepul servisi uxlab qolsa ham, Telegram xabar yuborganda servis uyg'onadi.
api_server.py da faqat:  register_telegram(app)  chaqiriladi.
"""
import asyncio
import hashlib
import hmac
import html
import logging
import os
from pathlib import Path
from typing import Optional

from aiogram import Bot, Dispatcher, Router
from aiogram.enums import ParseMode
from aiogram.filters import Command, CommandStart
from aiogram.types import (
    CallbackQuery,
    FSInputFile,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    Message,
    Update,
    WebAppInfo,
)
from fastapi import FastAPI, Header, HTTPException, Request

logger = logging.getLogger("telegram_bot")

# Token faqat Render Environment'dan olinadi (kodga yozilmaydi!)
BOT_TOKEN = os.environ.get("BOT_TOKEN", "").strip()

WEB_APP_URL = os.environ.get(
    "WEB_APP_URL", "https://xojaahror-xv.github.io/perfection-webapp/"
).strip()

# ============ SHU YERNI O'ZINGIZ TO'LDIRING ============
# Bo'sh ("") qoldirilsa, tegishli tugma/qator botda chiqmaydi.
CHANNEL_URL = ""      # masalan: "https://t.me/sizning_kanalingiz"
ADMIN_USERNAME = ""   # masalan: "sizning_username" (@ belgisiz)
ADMIN_PHONE = ""      # masalan: "+998 90 123 45 67"
# ========================================================

WELCOME_IMAGE = Path(__file__).parent / "assets" / "welcome.png"
WEBHOOK_PATH = "/telegram/webhook"
# Telegram yuboradigan maxfiy sarlavha (tokendan olinadi, alohida sozlash shart emas)
WEBHOOK_SECRET = (
    hashlib.sha256(("wh:" + BOT_TOKEN).encode()).hexdigest()[:48] if BOT_TOKEN else ""
)

router = Router()
dp = Dispatcher()
dp.include_router(router)

bot: Optional[Bot] = None
if BOT_TOKEN:
    try:
        bot = Bot(token=BOT_TOKEN)
    except Exception as e:  # noto'g'ri token formati
        print(f"[telegram_bot] Bot yaratilmadi: {e}")


def build_keyboard() -> InlineKeyboardMarkup:
    rows = [
        [InlineKeyboardButton(text="📱 Ilovani ochish", web_app=WebAppInfo(url=WEB_APP_URL))]
    ]
    second_row = [InlineKeyboardButton(text="ℹ️ Yordam", callback_data="help")]
    if CHANNEL_URL:
        second_row.append(InlineKeyboardButton(text="📣 Kanalimiz", url=CHANNEL_URL))
    rows.append(second_row)
    if ADMIN_USERNAME:
        rows.append(
            [InlineKeyboardButton(text="💬 Admin bilan bog'lanish", url=f"https://t.me/{ADMIN_USERNAME}")]
        )
    return InlineKeyboardMarkup(inline_keyboard=rows)


def build_help_text() -> str:
    lines = [
        "ℹ️ <b>Yordam</b>",
        "",
        "Platformadan foydalanishda savol yoki muammo bo'lsa, biz bilan bog'laning:",
        "",
    ]
    if ADMIN_USERNAME:
        lines.append(f"💬 Telegram: @{html.escape(ADMIN_USERNAME)}")
    if ADMIN_PHONE:
        lines.append(f"📞 Telefon: {html.escape(ADMIN_PHONE)}")
    if CHANNEL_URL:
        lines.append(f"📣 Kanal: {html.escape(CHANNEL_URL)}")
    if not (ADMIN_USERNAME or ADMIN_PHONE or CHANNEL_URL):
        lines.append("Tez orada aloqa ma'lumotlari qo'shiladi.")
    lines += ["", "Boshlash uchun «📱 Ilovani ochish» tugmasini bosing."]
    return "\n".join(lines)


@router.message(CommandStart())
async def cmd_start(message: Message):
    name = html.escape(message.from_user.full_name or "do'stim")
    caption = (
        f"Assalomu alaykum, <b>{name}</b>! 👋\n"
        f"<b>Perfection English</b> botiga xush kelibsiz.\n\n"
        f"Bu yerda ingliz tilini oson va qiziqarli o'rganasiz:\n"
        f"📚 Video darslar va grammatika\n"
        f"📝 Reading, Listening va Writing testlari\n"
        f"🤖 AI yordamida yozma ishni tekshirish\n"
        f"🏆 XP, kunlik streak va reyting\n\n"
        f"Boshlash uchun pastdagi tugmani bosing 👇"
    )
    keyboard = build_keyboard()

    if WELCOME_IMAGE.exists():
        try:
            await message.answer_photo(
                photo=FSInputFile(WELCOME_IMAGE),
                caption=caption,
                reply_markup=keyboard,
                parse_mode=ParseMode.HTML,
            )
            return
        except Exception as e:
            logger.error(f"Rasm yuborilmadi: {e}")

    await message.answer(caption, reply_markup=keyboard, parse_mode=ParseMode.HTML)


@router.message(Command("help"))
async def cmd_help(message: Message):
    await message.answer(build_help_text(), parse_mode=ParseMode.HTML)


@router.callback_query(lambda c: c.data == "help")
async def help_callback(callback: CallbackQuery):
    try:
        await callback.answer()
        await callback.message.answer(build_help_text(), parse_mode=ParseMode.HTML)
    except Exception as e:
        logger.error(f"Callback xatosi: {e}")


# ---------------- FastAPI bilan ulash ----------------

async def telegram_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: Optional[str] = Header(default=None),
):
    if bot is None:
        raise HTTPException(status_code=503, detail="Bot sozlanmagan.")
    if not x_telegram_bot_api_secret_token or not hmac.compare_digest(
        x_telegram_bot_api_secret_token, WEBHOOK_SECRET
    ):
        raise HTTPException(status_code=403, detail="Forbidden")
    try:
        data = await request.json()
        update = Update.model_validate(data, context={"bot": bot})
        await dp.feed_update(bot, update)
    except Exception:
        logger.exception("Webhook update'ni qayta ishlashda xato")
    # Telegram qayta-qayta yubormasligi uchun doim 200 qaytaramiz
    return {"ok": True}


async def _on_startup():
    if bot is None:
        print("[telegram_bot] BOT_TOKEN yo'q, bot o'chirilgan.")
        return
    base = (os.environ.get("WEBHOOK_BASE_URL") or os.environ.get("RENDER_EXTERNAL_URL") or "").rstrip("/")
    if not base:
        print("[telegram_bot] Server manzili topilmadi (RENDER_EXTERNAL_URL / WEBHOOK_BASE_URL).")
        return
    try:
        await bot.set_webhook(
            url=base + WEBHOOK_PATH,
            secret_token=WEBHOOK_SECRET,
            allowed_updates=["message", "callback_query"],
        )
        print(f"[telegram_bot] Webhook o'rnatildi: {base}{WEBHOOK_PATH}")
    except Exception as e:
        print(f"[telegram_bot] Webhook o'rnatilmadi: {e}")


async def _on_shutdown():
    if bot is not None:
        try:
            await bot.session.close()
        except Exception:
            pass


def register_telegram(app: FastAPI) -> None:
    app.add_api_route(WEBHOOK_PATH, telegram_webhook, methods=["POST"], include_in_schema=False)
    # api_server.py dagi @app.on_event("startup") bilan bir xil usul
    app.on_event("startup")(_on_startup)
    app.on_event("shutdown")(_on_shutdown)
