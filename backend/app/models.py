import enum
from datetime import datetime


class Gender(str, enum.Enum):
    M = "M"
    F = "F"
    OTHER = "OTHER"
    NA = "NA"
