from sqlalchemy import Boolean, Column, DateTime, Integer, JSON, String, Text
from sqlalchemy.sql import func
from database import Base


class Student(Base):
    __tablename__ = "students"

    id = Column(String, primary_key=True, index=True)
    name = Column(String, nullable=False)
    full_name = Column(String, nullable=False)
    phone = Column(String, default="")
    level = Column(String, default="Beginner")
    username = Column(String, default="")
    xp = Column(Integer, default=50)
    streak = Column(Integer, default=1)
    last_login_date = Column(String, default="")
    login_history = Column(JSON, default=list)
    avatar = Column(Text, default="")
    is_premium = Column(Boolean, default=False)
    completed_lessons = Column(JSON, default=list)
    registered_at = Column(String, default="")
    joined_at = Column(String, default="")
    updated_at = Column(DateTime, default=func.now(), onupdate=func.now())


class ReadingTest(Base):
    __tablename__ = "reading_tests"

    db_id = Column(Integer, primary_key=True, autoincrement=True)
    level = Column(String, index=True, nullable=False)
    test_id = Column(Integer, nullable=False, default=1)
    title = Column(String, nullable=False)
    content = Column(Text, nullable=False)
    questions = Column(JSON, default=list)


class ListeningTest(Base):
    __tablename__ = "listening_tests"

    db_id = Column(Integer, primary_key=True, autoincrement=True)
    level = Column(String, index=True, nullable=False)
    test_id = Column(Integer, nullable=False, default=1)
    title = Column(String, nullable=False)
    youtube_id = Column(String, nullable=False)
    questions = Column(JSON, default=list)


class PhraseItem(Base):
    __tablename__ = "phrases"

    db_id = Column(Integer, primary_key=True, autoincrement=True)
    en = Column(String, nullable=False)
    uz = Column(String, nullable=False)


class GrammarTopic(Base):
    __tablename__ = "grammar_topics"

    db_id = Column(Integer, primary_key=True, autoincrement=True)
    topic = Column(String, nullable=False)
    desc = Column(Text, nullable=False)


class WritingTask(Base):
    __tablename__ = "writing_tasks"

    db_id = Column(Integer, primary_key=True, autoincrement=True)
    level = Column(String, nullable=False)
    task_id = Column(Integer, nullable=False, default=1)
    title = Column(String, nullable=False)
    prompt = Column(Text, nullable=False)
    image = Column(Text, nullable=True)
    attachment = Column(Text, nullable=True)
    attachment_name = Column(Text, nullable=True)


class VideoLesson(Base):
    __tablename__ = "video_lessons"

    db_id = Column(Integer, primary_key=True, autoincrement=True)
    level = Column(String, nullable=False)
    order = Column(Integer, nullable=False, default=1)
    title = Column(String, nullable=False)
    video_url = Column(String, nullable=False)
    description = Column(Text, default="")
