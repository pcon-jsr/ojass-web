from datetime import datetime

from pydantic import BaseModel, Field, field_validator

# qr systummmm

class RoomAllotIn(BaseModel):
    hostel: str = Field(min_length=1, max_length=60)
    room_number: str = Field(min_length=1, max_length=20)
    notes: str | None = Field(default=None, max_length=200)

    @field_validator("hostel", "room_number", "notes", mode="before")
    @classmethod
    def tidy(cls, v):
        return " ".join(v.split()) if isinstance(v, str) else v


class MyAccommodationOut(BaseModel):
    allotted: bool
    hostel: str | None
    room_number: str | None
    qr_token: str
    qr_payload: str  # put this string in the QR code


class AccommodationScanOut(BaseModel):
    allotted: bool
    name: str
    username: str
    ojass_id: str | None
    college: str
    phone: str | None
    hostel: str | None
    room_number: str | None
    notes: str | None


class AccommodationRow(BaseModel):
    candidate_id: int
    username: str
    name: str
    ojass_id: str | None
    college: str
    phone: str | None
    hostel: str | None
    room_number: str | None
    notes: str | None
    allotted: bool
    allotted_at: datetime | None