"""Jobs: what is running, its log, cancelling it (Studio API)."""
from __future__ import annotations


from fastapi import APIRouter, HTTPException

from .core import jobs

router = APIRouter()


@router.get("/api/jobs")
def list_jobs() -> list[dict]:
    return [j.public() for j in jobs.snapshot()]


@router.get("/api/jobs/{jid}")
def get_job(jid: str) -> dict:
    j = jobs.jobs.get(jid)
    if not j:
        raise HTTPException(404)
    return j.public()


@router.get("/api/jobs/{jid}/log")
def job_log(jid: str, after: int = 0) -> dict:
    """The job's step-by-step log (verbose view): lines newer than `after`."""
    j = jobs.jobs.get(jid)
    if not j:
        raise HTTPException(404)
    return j.log_after(after)


@router.post("/api/jobs/{jid}/cancel")
def cancel_job(jid: str) -> dict:
    return {"cancelled": jobs.cancel(jid)}
