from app.config import settings
from app.models import Candidate


def fee_for(candidate: Candidate) -> int:
    """Registration fee in paise for this candidate."""
    return settings.nitjsr_fee_paise if candidate.is_nitjsr else settings.registration_fee_paise
