"""Studio draft metadata. Photo bytes and payment data are not stored in previews."""
from core.database import Base
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, func


class AIStudioDraft(Base):
    __tablename__ = "ai_studio_drafts"

    id = Column(String(36), primary_key=True)
    user_id = Column(String(255), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    service_id = Column(String(32), nullable=False)
    style_id = Column(String(32), nullable=False)
    description = Column(Text, nullable=False, default="")
    reference_present = Column(Boolean, nullable=False, default=False)
    price_kzt = Column(Integer, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
