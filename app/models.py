from datetime import date, datetime, timezone
from typing import Annotated, Literal
from uuid import uuid4
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

def uid(): return uuid4().hex
def now(): return datetime.now(timezone.utc).isoformat(timespec="microseconds")
def asjson(obj): return obj.model_dump(mode="json")

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=140)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, max_length=1500)]
ID = Annotated[str, StringConstraints(pattern=r'^[a-zA-Z0-9_.-]{1,100}$')]
Kg = Annotated[float, Field(ge=0, le=1200, allow_inf_nan=False)]
Number = Annotated[float, Field(ge=0, le=100000, allow_inf_nan=False)]
DayList = Annotated[list[Annotated[int, Field(ge=0, le=6)]], Field(min_length=1, max_length=7)]

SetType = Literal["straight", "myorep", "myorep_match", "mfd"]
PriorityTier = Literal["emphasize", "grow", "maintain"]

class Data(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

class Profile(Data):
    name: Name = "Dan"
    sex: Literal["Masculin", "Feminin", "Altul"] = "Masculin"
    age: int = Field(19, ge=18, le=110)
    height: float = Field(186, ge=80, le=250)
    weight: float = Field(105, ge=30, le=500)
    steps_min: int = Field(15000, ge=0, le=100000)
    steps_max: int = Field(20000, ge=0, le=150000)
    training_days: DayList = [0, 2, 4]
    goal_sessions: int = Field(5, ge=1, le=7)
    cardio: Note = "15–20 minute de zona 2 după antrenamentele de forță"
    goal: Note = "Reducerea masei grase și refacerea, apoi creșterea masei musculare"
    kcal: int = Field(2500, ge=500, le=10000)
    protein: int = Field(200, ge=0, le=1000)
    fat: int = Field(85, ge=0, le=800)
    carbs: int = Field(234, ge=0, le=2000)
    preferences: Note = "Maximum trei serii de lucru pe exercițiu implicit. Prefer ramatul la bara T. Fără flexii inverse automate. Interes pentru umeri, biceps, antebrațe și gambe."
    constraints: Note = "La oboseală, extensia activă a cotului poate deveni dificilă în exercițiile pentru triceps."
    @model_validator(mode="after")
    def ranges(self):
        if self.steps_max < self.steps_min or len(set(self.training_days)) != len(self.training_days):
            raise ValueError("Interval sau zile incorecte.")
        return self

class Provider(Data):
    provider: Literal["ollama", "compatible", "openrouter"] = "ollama"
    endpoint: str = Field("", max_length=350)
    model: Name = "qwen2.5:3b"
    vision: bool = False
    share_context: bool = False
    memory: bool = True

class ProviderEdit(Provider):
    key: str | None = Field(None, max_length=4096)
    forget_key: bool = False

class Memory(Data):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=650)]

class Title(Data):
    title: Name

class Exercise(Data):
    name: Name
    muscle: Name
    indirect: str = Field("", max_length=80)
    sets: int = Field(3, ge=1, le=20)
    low: int = Field(8, ge=1, le=200)
    high: int = Field(12, ge=1, le=300)
    @model_validator(mode="after")
    def ordered(self):
        if self.high < self.low:
            raise ValueError("Interval de repetări invalid.")
        return self

class Program(Data):
    title: Name
    split: Literal["Full body", "Upper/lower", "Push/pull/legs", "Personalizat"] = "Full body"
    days: DayList = [0, 2, 4]
    exercises: list[Exercise] = Field(min_length=1, max_length=40)

class Start(Data):
    day: date
    program_id: ID | None = None
    title: Name = "Sesiune liberă"

class SetEntry(Data):
    exercise: Name
    muscle: Name
    indirect: str = Field("", max_length=80)
    substitute_for: str = Field("", max_length=140)
    reps: int = Field(ge=1, le=500)
    kg: Kg = 0
    rir: int = Field(2, ge=0, le=10)
    target_rir: int | None = Field(None, ge=0, le=10)
    target_reps: int | None = Field(None, ge=1, le=500)
    target_kg: Kg | None = None
    set_type: SetType = "straight"
    pain: int = Field(0, ge=0, le=10)
    limitation: Note = ""

class MuscleConfig(Data):
    muscle: Name
    priority: PriorityTier = "grow"
    mev: int = Field(6, ge=0, le=30)
    mav: int = Field(14, ge=1, le=40)
    mrv: int = Field(20, ge=2, le=50)

class MesoExercise(Exercise):
    set_type: SetType = "straight"
    start_kg: Kg = 0
    increment_kg: float = Field(2.5, ge=0.25, le=50)

class MesoDay(Data):
    day_index: int = Field(ge=0, le=6)
    title: Name
    exercises: list[MesoExercise] = Field(min_length=1, max_length=25)

class Mesocycle(Data):
    title: Name
    weeks: int = Field(5, ge=4, le=8)
    current_week: int = Field(1, ge=1, le=8)
    active: bool = True
    muscles: list[MuscleConfig] = Field(min_length=1, max_length=20)
    days: list[MesoDay] = Field(min_length=1, max_length=7)

class StartMesoSession(Data):
    day: date
    mesocycle_id: ID
    day_index: int = Field(ge=0, le=6)
    week: int | None = Field(None, ge=1, le=8)

class MuscleFeedback(Data):
    workout_id: ID
    mesocycle_id: ID | None = None
    week: int = Field(1, ge=1, le=8)
    muscle: Name
    soreness: int = Field(1, ge=0, le=3)
    pump: int = Field(2, ge=0, le=3)
    workload: int = Field(1, ge=0, le=3)

class Food(Data):
    name: Name
    state: Literal["crud", "gătit", "uscat", "ca atare"]
    kcal: float = Field(ge=0, le=950)
    protein: float = Field(ge=0, le=100)
    carbs: float = Field(ge=0, le=100)
    fat: float = Field(ge=0, le=100)
    fiber: float | None = Field(None, ge=0, le=100)
    sodium: Number | None = None
    potassium: Number | None = None
    source: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=420)]

class Ingredient(Data):
    food_id: ID
    grams: float = Field(gt=0, le=20000)

class SavedMeal(Data):
    name: Name
    items: list[Ingredient] = Field(min_length=1, max_length=50)

class FoodLog(Ingredient):
    day: date
    meal: Name = "Gustare"

class LogMeal(Data):
    day: date
    meal: Name = "Masă"
    portions: float = Field(1, gt=0, le=20)

class Daily(Data):
    weight: float | None = Field(None, ge=30, le=500)
    waist: float | None = Field(None, ge=25, le=350)
    arm: float | None = Field(None, ge=10, le=120)
    steps: int | None = Field(None, ge=0, le=170000)
    cardio: int | None = Field(None, ge=0, le=1440)
    water: int | None = Field(None, ge=0, le=25000)
    sleep: float | None = Field(None, ge=0, le=24)
    recovery: Note = ""
    symptom: Note = ""
    complete: bool = False

class ChatTurn(Data):
    content: Annotated[str, StringConstraints(strip_whitespace=True, max_length=10000)] = ""
    attachments: list[ID] = Field(default_factory=list, max_length=4)
    regenerate: bool = False
    day: date

class Login(Data):
    password: Annotated[str, StringConstraints(min_length=1, max_length=512)]
