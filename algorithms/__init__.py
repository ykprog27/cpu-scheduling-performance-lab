"""Registry of all seven CPU scheduling algorithms and their metadata."""

from __future__ import annotations

from typing import Any, Callable, Dict, List

from .fcfs import run_fcfs
from .priority import run_priority
from .priority_preemptive import run_priority_preemptive
from .priority_rr import run_priority_rr
from .round_robin import run_round_robin
from .sjf import run_sjf
from .srtf import run_srtf


ALGORITHMS: Dict[str, Dict[str, Any]] = {
    "FCFS": {
        "id": "FCFS",
        "name": "First Come First Served",
        "shortName": "FCFS",
        "type": "Non-preemptive",
        "requiresQuantum": False,
        "supportsAging": False,
        "usesPriority": False,
        "accentColor": "#48D6E8",
        "summary": "Executes processes strictly in the order they arrive, running each to completion.",
        "selectionRule": "Selects the ready process with the earliest arrival time (FIFO order).",
        "arrivalHandling": "Newly arrived processes wait at the back of the queue until the current process finishes.",
        "preemption": "Not possible. Once dispatched, a process holds the CPU until completion.",
        "tieBreaking": "Original input order for identical arrival times.",
        "pros": [
            "Simple to understand, implement, and reason about.",
            "Zero preemption overhead and minimal context switches.",
            "No starvation — every process eventually runs.",
        ],
        "cons": [
            "Suffers from the Convoy Effect when a long process blocks short ones.",
            "High average waiting time when burst times vary widely.",
            "Poor responsiveness for interactive tasks.",
        ],
        "starvation": "None. Execution order is bounded by earlier arrivals.",
        "runner": run_fcfs,
    },
    "SJF": {
        "id": "SJF",
        "name": "Shortest Job First",
        "shortName": "SJF",
        "type": "Non-preemptive",
        "requiresQuantum": False,
        "supportsAging": False,
        "usesPriority": False,
        "accentColor": "#42C6A5",
        "summary": "Selects the waiting process with the smallest total burst time whenever the CPU becomes free.",
        "selectionRule": "Among all arrived, unfinished processes, chooses the minimum burst time.",
        "arrivalHandling": "Arrivals during execution enter the ready pool and are considered at the next completion.",
        "preemption": "Not possible. The selected job runs uninterrupted until completion.",
        "tieBreaking": "Earlier arrival time, then original input order.",
        "pros": [
            "Provably minimizes average waiting time for a fixed set of simultaneous jobs.",
            "Clears short jobs quickly, reducing backlog.",
        ],
        "cons": [
            "Requires knowing or estimating burst times in advance.",
            "Long jobs can wait indefinitely if short jobs keep arriving.",
        ],
        "starvation": "Possible for long-burst processes under continuous short-job arrivals.",
        "runner": run_sjf,
    },
    "SRTF": {
        "id": "SRTF",
        "name": "Shortest Remaining Time First",
        "shortName": "SRTF",
        "type": "Preemptive",
        "requiresQuantum": False,
        "supportsAging": False,
        "usesPriority": False,
        "accentColor": "#5EEAD4",
        "summary": "Preemptive counterpart of SJF that always runs the ready process with the least remaining CPU time.",
        "selectionRule": "Selects the ready process with the smallest remaining burst time.",
        "arrivalHandling": "Each arrival triggers a comparison; preemption occurs only if the newcomer has a strictly shorter remaining time.",
        "preemption": "Yes. Preempts only on strictly smaller remaining time (no preemption on ties).",
        "tieBreaking": "Earlier arrival time, then original input order.",
        "pros": [
            "Optimal average waiting time across preemptive scheduling with known bursts.",
            "Gives fast turnaround and response for short incoming jobs.",
        ],
        "cons": [
            "More context switches than non-preemptive SJF.",
            "Requires remaining-time tracking or burst prediction.",
        ],
        "starvation": "Possible for long jobs if shorter jobs continuously arrive.",
        "runner": run_srtf,
    },
    "RR": {
        "id": "RR",
        "name": "Round Robin",
        "shortName": "Round Robin",
        "type": "Preemptive",
        "requiresQuantum": True,
        "supportsAging": False,
        "usesPriority": False,
        "accentColor": "#9B8CFF",
        "summary": "Time-sharing scheduler that cycles through ready processes in FIFO order using a fixed time quantum.",
        "selectionRule": "Dispatches the process at the front of the FIFO ready queue for up to one time quantum.",
        "arrivalHandling": "When arrivals occur at the exact timestamp a quantum expires, newly arrived processes are enqueued before the expired process.",
        "preemption": "Yes, via time-quantum expiration.",
        "tieBreaking": "FIFO arrival order, then original input order.",
        "pros": [
            "Fair CPU sharing and predictable response time for interactive workloads.",
            "No starvation — every ready process runs within bounded waiting rounds.",
        ],
        "cons": [
            "Small quantums create high context-switch overhead.",
            "Very large quantums degrade into FCFS behavior.",
        ],
        "starvation": "None. Every ready process receives CPU time in cyclic order.",
        "runner": run_round_robin,
    },
    "PRIORITY": {
        "id": "PRIORITY",
        "name": "Non-preemptive Priority",
        "shortName": "Priority",
        "type": "Non-preemptive",
        "requiresQuantum": False,
        "supportsAging": False,
        "usesPriority": True,
        "accentColor": "#F4B860",
        "summary": "Runs the ready process with the highest priority (lowest numeric priority value) to completion.",
        "selectionRule": "Selects the ready process with the smallest priority integer.",
        "arrivalHandling": "Arrivals wait until the current process completes, even if they have higher priority.",
        "preemption": "Not possible. Once running, a process finishes uninterrupted.",
        "tieBreaking": "Earlier arrival time, then original input order.",
        "pros": [
            "Directly reflects relative process importance or urgency.",
            "Lower context-switch overhead than preemptive priority.",
        ],
        "cons": [
            "Low-priority processes can wait indefinitely without aging.",
            "Urgent arrivals must wait for the running low-priority process to finish.",
        ],
        "starvation": "Possible for low-priority processes when higher-priority work keeps arriving.",
        "runner": run_priority,
    },
    "PRIORITY_PREEMPTIVE": {
        "id": "PRIORITY_PREEMPTIVE",
        "name": "Preemptive Priority",
        "shortName": "Priority (P)",
        "type": "Preemptive",
        "requiresQuantum": False,
        "supportsAging": True,
        "usesPriority": True,
        "accentColor": "#F07878",
        "summary": "Always executes the highest-priority ready process, preempting immediately on strictly higher-priority arrivals. Supports optional Aging.",
        "selectionRule": "Selects the ready process with the smallest effective priority value.",
        "arrivalHandling": "A newly arrived process preempts the running process only if its effective priority is strictly higher (smaller number).",
        "preemption": "Yes, on strictly higher effective priority (no preemption on equal priority).",
        "tieBreaking": "Earlier arrival time, then original input order.",
        "pros": [
            "Immediate responsiveness for critical high-priority tasks.",
            "Optional aging prevents indefinite starvation by boosting waiting processes.",
        ],
        "cons": [
            "Starvation occurs without aging when high-priority tasks keep arriving.",
            "Increased context switching compared with non-preemptive priority.",
        ],
        "starvation": "High risk without aging; mitigated when aging boosts waiting processes over time.",
        "runner": run_priority_preemptive,
    },
    "PRIORITY_RR": {
        "id": "PRIORITY_RR",
        "name": "Priority with Round Robin",
        "shortName": "Priority + RR",
        "type": "Preemptive",
        "requiresQuantum": True,
        "supportsAging": False,
        "usesPriority": True,
        "accentColor": "#60A5FA",
        "summary": "Groups ready processes by priority level and shares CPU time within the highest active level using Round Robin.",
        "selectionRule": "Chooses the front process of the FIFO queue belonging to the highest active priority level.",
        "arrivalHandling": "A strictly higher-priority arrival immediately preempts the current process; interrupted processes restart with a fresh quantum when later rescheduled.",
        "preemption": "Yes, both on strictly higher-priority arrival and on time-quantum expiration when peers share the level.",
        "tieBreaking": "FIFO order within each priority queue (earlier arrival, then input order).",
        "pros": [
            "Combines importance-based scheduling with fairness among equal-priority peers.",
            "Avoids unnecessary switches when a process is alone at the highest priority level.",
        ],
        "cons": [
            "Lower priority levels can still starve if higher levels remain continuously busy.",
            "Sensitive to time quantum choice for equal-priority groups.",
        ],
        "starvation": "Possible for lower-priority groups under continuous higher-priority load.",
        "runner": run_priority_rr,
    },
}


ALGORITHM_ORDER: List[str] = [
    "FCFS",
    "SJF",
    "SRTF",
    "RR",
    "PRIORITY",
    "PRIORITY_PREEMPTIVE",
    "PRIORITY_RR",
]


def list_algorithm_metadata() -> List[Dict[str, Any]]:
    """Return serializable metadata for all seven algorithms."""
    result: List[Dict[str, Any]] = []
    for alg_id in ALGORITHM_ORDER:
        meta = dict(ALGORITHMS[alg_id])
        meta.pop("runner", None)
        result.append(meta)
    return result


def get_algorithm_runner(algorithm_id: str) -> Callable[..., Dict[str, Any]]:
    """Look up the Python implementation for an algorithm ID."""
    key = algorithm_id.strip().upper()
    if key not in ALGORITHMS:
        raise ValueError(f"Unsupported algorithm ID: {algorithm_id}")
    return ALGORITHMS[key]["runner"]
