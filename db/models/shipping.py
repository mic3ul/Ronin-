from datetime import datetime

import ormar

from db.database import ormar_config


class ShippingProfile(ormar.Model):
    """A moderator's explicit opt-in and self-declared shipping gender."""

    ormar_config = ormar_config.copy(tablename="shipping_profiles")

    id: int = ormar.Integer(primary_key=True, autoincrement=True)
    user_id: int = ormar.BigInteger(unique=True)
    gender: str = ormar.String(max_length=8)
    opted_in: bool = ormar.Boolean(default=True)
    updated_at: datetime = ormar.DateTime(default=datetime.utcnow)


class ShippingInteraction(ormar.Model):
    """Public, observed interaction score between two opted-in moderators."""

    ormar_config = ormar_config.copy(tablename="shipping_interactions")

    id: int = ormar.Integer(primary_key=True, autoincrement=True)
    chat_id: int = ormar.BigInteger()
    user_low: int = ormar.BigInteger()
    user_high: int = ormar.BigInteger()
    score: int = ormar.Integer(default=0)


class ShippingPair(ormar.Model):
    """Pair history used to avoid repeating the same couple in later videos."""

    ormar_config = ormar_config.copy(tablename="shipping_pairs")

    id: int = ormar.Integer(primary_key=True, autoincrement=True)
    channel_id: int = ormar.BigInteger()
    user_low: int = ormar.BigInteger()
    user_high: int = ormar.BigInteger()
    created_at: datetime = ormar.DateTime(default=datetime.utcnow)
