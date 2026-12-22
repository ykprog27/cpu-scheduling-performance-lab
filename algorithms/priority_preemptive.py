"""Preemptive Priority Scheduling with optional Aging support.

Rules:
- Smaller priority number means higher priority.
- Always select the ready process with the smallest effective priority value.
- Preempt ONLY when another ready process has a STRICTLY higher priority
  (smaller effective priority number). Do NOT preempt on equal priority.
- Break ties using earlier Arrival Time, then original input order.

Aging Policy (when enabled):
- Track how many consecutive time units each ready process waits in the Ready Queue.
- Whenever a ready process's continuous wait reaches `aging_interval`, decrease its
  `effectivePriority` by `aging_step` (never going below `min_priority`), leaving
  the original `priority` untouched.
- Reset that process's `waitingInQueue` counter to 0 after each boost so the next
  boost requires waiting another full `aging_interval`.
- Record every boost as an `AGING_BOOST` simulation event.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from .common import (
    IDLE_ID,
    ContextSwitchTracker,
    StepRecorder,
    append_timeline_segment,
    build_result,
    mark_arrivals_at_time,
    prepare_processes,
)


def _priority_key(proc: Dict[str, Any]) -> tuple:
    return (proc["effectivePriority"], proc["arrivalTime"], proc["inputOrder"])


def run_priority_preemptive(
    raw_processes: List[Dict[str, Any]],
    aging_enabled: bool = False,
    aging_interval: int = 5,
    aging_step: int = 1,
    min_priority: int = 0,
    **_: Any,
) -> Dict[str, Any]:
    if aging_enabled:
        if not isinstance(aging_interval, int) or isinstance(aging_interval, bool) or aging_interval <= 0:
            raise ValueError("Aging interval must be a positive integer.")
        if not isinstance(aging_step, int) or isinstance(aging_step, bool) or aging_step <= 0:
            raise ValueError("Aging step must be a positive integer.")
        if not isinstance(min_priority, int) or isinstance(min_priority, bool):
            raise ValueError("Minimum priority limit must be an integer.")

    processes = prepare_processes(raw_processes)
    timeline: List[Dict[str, Any]] = []
    recorder = StepRecorder()
    switches = ContextSwitchTracker()
    arrived_ids: set = set()
    ready_list: List[Dict[str, Any]] = []
    aging_events: List[Dict[str, Any]] = []

    running: Optional[Dict[str, Any]] = None
    completed_count = 0
    total_processes = len(processes)
    current_time = 0
    idle_active = False

    while completed_count < total_processes:
        # 1. Process arrivals at the current timestamp.
        newly = mark_arrivals_at_time(processes, current_time, arrived_ids)
        for p in newly:
            ready_list.append(p)
            ready_list.sort(key=_priority_key)
            extra = (
                f" Running process {running['id']} has effective priority {running['effectivePriority']}."
                if running is not None
                else ""
            )
            recorder.record(
                time=current_time,
                event_type="ARRIVAL",
                running_process=running["id"] if running else None,
                ready_queue=[q["id"] for q in ready_list],
                processes=processes,
                timeline=timeline,
                explanation=(
                    f"Process {p['id']} arrived at time {current_time} (priority {p['priority']}, burst {p['burstTime']}).{extra}"
                ),
                context_switches_so_far=switches.count,
            )

        # 2. Complete running process if finished.
        if running is not None and running["remainingTime"] == 0:
            running["completionTime"] = current_time
            running["state"] = "COMPLETED"
            finished_id = running["id"]
            running = None
            completed_count += 1
            ready_list.sort(key=_priority_key)

            recorder.record(
                time=current_time,
                event_type="COMPLETION",
                running_process=None,
                ready_queue=[q["id"] for q in ready_list],
                processes=processes,
                timeline=timeline,
                explanation=f"Process {finished_id} completed execution at time {current_time}.",
                context_switches_so_far=switches.count,
            )
            if completed_count == total_processes:
                break

        # 3. Apply Aging to ready processes that have waited a full aging interval.
        if aging_enabled and ready_list:
            boosted_any = False
            for p in list(ready_list):
                if p["waitingInQueue"] >= aging_interval:
                    if p["effectivePriority"] > min_priority:
                        old_eff = p["effectivePriority"]
                        new_eff = max(min_priority, old_eff - aging_step)
                        waited = p["waitingInQueue"]
                        p["effectivePriority"] = new_eff
                        p["waitingInQueue"] = 0
                        boosted_any = True
                        ready_list.sort(key=_priority_key)

                        event_info = {
                            "time": current_time,
                            "processId": p["id"],
                            "originalPriority": p["priority"],
                            "oldEffectivePriority": old_eff,
                            "newEffectivePriority": new_eff,
                            "waited": waited,
                        }
                        aging_events.append(event_info)

                        recorder.record(
                            time=current_time,
                            event_type="AGING_BOOST",
                            running_process=running["id"] if running else None,
                            ready_queue=[q["id"] for q in ready_list],
                            processes=processes,
                            timeline=timeline,
                            explanation=(
                                f"Aging boost: {p['id']} waited {waited} time unit(s) in the Ready Queue. "
                                f"Effective priority improved from {old_eff} to {new_eff} "
                                f"(original priority remains {p['priority']}). Waiting counter reset to 0."
                            ),
                            context_switches_so_far=switches.count,
                        )
                    else:
                        # Already at minimum priority limit; reset waiting counter to avoid redundant checks.
                        p["waitingInQueue"] = 0
            if boosted_any:
                ready_list.sort(key=_priority_key)

        # 4. Preempt only when a ready process has a STRICTLY higher priority (smaller number).
        if running is not None and ready_list:
            ready_list.sort(key=_priority_key)
            best = ready_list[0]
            if best["effectivePriority"] < running["effectivePriority"]:
                preempted = running
                preempted["state"] = "READY"
                preempted["waitingInQueue"] = 0
                ready_list.append(preempted)
                ready_list.sort(key=_priority_key)

                ready_list.remove(best)
                running = best
                running["state"] = "RUNNING"
                running["waitingInQueue"] = 0
                if running["firstStartTime"] is None:
                    running["firstStartTime"] = current_time
                switches.record_dispatch(running["id"])
                idle_active = False

                recorder.record(
                    time=current_time,
                    event_type="PREEMPTION",
                    running_process=running["id"],
                    ready_queue=[q["id"] for q in ready_list],
                    processes=processes,
                    timeline=timeline,
                    explanation=(
                        f"Process {best['id']} has higher effective priority ({best['effectivePriority']}) than "
                        f"{preempted['id']} ({preempted['effectivePriority']}). Therefore, {preempted['id']} is preempted "
                        f"at time {current_time} and {best['id']} is dispatched (context switch)."
                    ),
                    context_switches_so_far=switches.count,
                )

        # 5. Dispatch if CPU is free, or record IDLE.
        if running is None:
            if ready_list:
                ready_list.sort(key=_priority_key)
                running = ready_list.pop(0)
                running["state"] = "RUNNING"
                running["waitingInQueue"] = 0
                if running["firstStartTime"] is None:
                    running["firstStartTime"] = current_time
                switched = switches.record_dispatch(running["id"])
                idle_active = False
                switch_note = " (context switch)" if switched else ""

                recorder.record(
                    time=current_time,
                    event_type="DISPATCH",
                    running_process=running["id"],
                    ready_queue=[q["id"] for q in ready_list],
                    processes=processes,
                    timeline=timeline,
                    explanation=(
                        f"Process {running['id']} is dispatched at time {current_time}{switch_note} with highest "
                        f"effective priority ({running['effectivePriority']})."
                    ),
                    context_switches_so_far=switches.count,
                )
            else:
                if not idle_active:
                    idle_active = True
                    recorder.record(
                        time=current_time,
                        event_type="IDLE",
                        running_process=None,
                        ready_queue=[],
                        processes=processes,
                        timeline=timeline,
                        explanation=f"CPU becomes IDLE at time {current_time} because no process is ready.",
                        context_switches_so_far=switches.count,
                    )
                append_timeline_segment(
                    timeline,
                    IDLE_ID,
                    current_time,
                    current_time + 1,
                    "No process was ready to execute.",
                )
                current_time += 1
                continue

        # 6. Execute running process for 1 time unit and increment waiting time for ready processes.
        reason = (
            f"{running['id']} held the highest effective priority ({running['effectivePriority']}) at time {current_time}."
        )
        append_timeline_segment(timeline, running["id"], current_time, current_time + 1, reason)
        running["remainingTime"] -= 1
        for waiting_proc in ready_list:
            waiting_proc["waitingInQueue"] += 1
            waiting_proc["totalWaited"] += 1
        current_time += 1

    recorder.record(
        time=current_time,
        event_type="SIMULATION_END",
        running_process=None,
        ready_queue=[],
        processes=processes,
        timeline=timeline,
        explanation=f"All {total_processes} processes completed by time {current_time}.",
        context_switches_so_far=switches.count,
    )

    warnings: List[str] = []
    if aging_enabled and aging_events:
        warnings.append(
            f"Aging triggered {len(aging_events)} priority boost(s) (interval={aging_interval}, step={aging_step}, min={min_priority})."
        )

    return build_result(
        algorithm_id="PRIORITY_PREEMPTIVE",
        algorithm_name="Preemptive Priority",
        algorithm_type="Preemptive",
        processes=processes,
        timeline=timeline,
        steps=recorder.steps,
        context_switches=switches.count,
        warnings=warnings,
        extra={
            "agingEnabled": aging_enabled,
            "agingInterval": aging_interval,
            "agingStep": aging_step,
            "minPriority": min_priority,
            "agingEvents": aging_events,
        },
    )
