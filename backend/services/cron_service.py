import asyncio
import logging
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional
from database import get_db_cursor
from hub import engine

logger = logging.getLogger("omnistudio.cron")

class CronSchedulerService:
    def __init__(self, check_interval_seconds: int = 30):
        self.check_interval = check_interval_seconds
        self._task: Optional[asyncio.Task] = None
        self._is_running = False
        self.last_run_timestamp: Optional[str] = None
        self.last_run_executed_count = 0
        self.total_executed_since_start = 0
        self.last_supabase_ping: Optional[datetime] = None
        self.last_backup_timestamp: Optional[str] = None

    @property
    def is_running(self) -> bool:
        return self._is_running

    def start(self):
        if self._is_running:
            return
        self._is_running = True
        self._task = asyncio.create_task(self._run_loop())
        logger.info("Background Cron Scheduler started (interval: %ds)", self.check_interval)

    def stop(self):
        self._is_running = False
        if self._task and not self._task.done():
            self._task.cancel()
            logger.info("Background Cron Scheduler stopped")

    async def _run_loop(self):
        while self._is_running:
            try:
                # uploads are slow and blocking: keep them off the event loop
                executed = await asyncio.to_thread(self.run_due_posts)
                if executed:
                    logger.info("Cron worker processed %d job(s)", len(executed))
            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error("Error in cron worker loop: %s", e)

            # Supabase Keep-Alive: Ping every 48 hours to prevent free-tier 7-day auto-sleep
            try:
                await self.check_supabase_keepalive()
            except Exception as e:
                logger.debug("Keepalive check error: %s", e)

            # Daily Automated Backup snapshot
            try:
                await self.check_daily_backup()
            except Exception as e:
                logger.debug("Daily backup check error: %s", e)
            
            try:
                await asyncio.sleep(self.check_interval)
            except asyncio.CancelledError:
                break

    def run_due_posts(self) -> List[Dict[str, Any]]:
        self.last_run_timestamp = datetime.now().isoformat()
        count = engine.tick()
        self.last_run_executed_count = count
        self.total_executed_since_start += count
        return [{}] * count

    async def check_supabase_keepalive(self):
        """Pings Supabase REST API every 48 hours to prevent free-tier 7-day inactivity pausing"""
        now = datetime.now(timezone.utc)
        if self.last_supabase_ping is None or (now - self.last_supabase_ping).total_seconds() >= 172800:
            try:
                from database import is_supabase, supabase_rest_request
                if is_supabase():
                    res = await asyncio.to_thread(supabase_rest_request, "studio_settings?select=setting_key&limit=1")
                    self.last_supabase_ping = now
                    logger.info("Supabase Keep-Alive Heartbeat executed: %s", "Success" if res.get("success") else res.get("error"))
            except Exception as e:
                logger.warning("Supabase Keep-Alive ping failed: %s", e)

    async def check_daily_backup(self):
        """Creates an automated database snapshot once every 24 hours at 03:00 UTC"""
        now = datetime.now(timezone.utc)
        today_str = now.strftime("%Y-%m-%d")
        if self.last_backup_timestamp != today_str and now.hour >= 3:
            try:
                from services.backup_service import create_system_backup, ensure_backup_dir, BACKUP_DIR
                # Every uvicorn worker runs this loop: whoever creates today's marker does the backup.
                ensure_backup_dir()
                marker = BACKUP_DIR / f".daily_{today_str}"
                try:
                    marker.touch(exist_ok=False)
                except FileExistsError:
                    self.last_backup_timestamp = today_str
                    return
                for old_marker in BACKUP_DIR.glob(".daily_*"):
                    if old_marker != marker:
                        old_marker.unlink(missing_ok=True)
                res = await asyncio.to_thread(create_system_backup)
                self.last_backup_timestamp = today_str
                if res.get("success"):
                    logger.info("Automated daily backup created: %s (%s MB)", res.get("filename"), res.get("size_mb"))
                    from hub.runtime import copy_offsite
                    await asyncio.to_thread(copy_offsite, res.get("filename", ""))
                else:
                    marker.unlink(missing_ok=True)
                    logger.warning("Automated daily backup failed: %s", res.get("error"))
            except Exception as e:
                logger.warning("Automated backup error: %s", e)

    def get_status(self) -> Dict[str, Any]:
        with get_db_cursor() as cur:
            cur.execute("SELECT COUNT(*), MIN(scheduled_at) FROM publish_posts WHERE status = 'scheduled'")
            count_row = cur.fetchone()
            scheduled_count = count_row[0] if count_row else 0
            next_scheduled_at = count_row[1] if count_row else None

        return {
            "is_running": self._is_running,
            "check_interval_seconds": self.check_interval,
            "last_run_timestamp": self.last_run_timestamp,
            "last_run_executed_count": self.last_run_executed_count,
            "total_executed_since_start": self.total_executed_since_start,
            "pending_scheduled_count": scheduled_count,
            "next_scheduled_at": next_scheduled_at,
            "last_supabase_ping": self.last_supabase_ping.isoformat() if self.last_supabase_ping else None,
            "last_backup_date": self.last_backup_timestamp
        }

cron_scheduler = CronSchedulerService(check_interval_seconds=30)
