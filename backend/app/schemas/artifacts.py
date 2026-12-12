from dataclasses import dataclass
from typing import Literal

ArtifactKind = Literal["table", "mermaid"]


@dataclass(frozen=True)
class ArtifactRequirement:
    kind: ArtifactKind
    label: str
