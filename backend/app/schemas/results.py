from pydantic import BaseModel, Field, model_validator


class ResultEntry(BaseModel):
    registration_id: int
    position: int | None = Field(default=None, ge=1, le=1000)  # null clears it


class ResultsIn(BaseModel):
    entries: list[ResultEntry] = Field(min_length=1, max_length=2000)

    @model_validator(mode="after")
    def unique(self):
        ids = [e.registration_id for e in self.entries]
        if len(set(ids)) != len(ids):
            raise ValueError("each registration can appear only once")
        return self


class Person(BaseModel):
    name: str
    username: str
    ojass_id: str | None


class ResultRow(BaseModel):
    registration_id: int
    who: str  # candidate name, or team name
    team_name: str | None
    members: list[str]  # usernames
    people: list[Person]
    checked_in: bool
    draft_position: int | None
    position: int | None  # published
    points: int | None  # what the draft position is worth


class ResultsOut(BaseModel):
    event_id: int
    results_published: bool
    rows: list[ResultRow]


class PublicResultRow(BaseModel):
    position: int
    name: str
    college: str | None
    members: list[str]  # team members' names (empty for individuals)
    points: int


class LeaderboardRow(BaseModel):
    rank: int
    username: str
    name: str
    college: str
    points: int
