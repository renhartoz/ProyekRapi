import argparse
import asyncio
import statistics
import time

import httpx


async def _one(client: httpx.AsyncClient, url: str, sem: asyncio.Semaphore) -> tuple[float, bool]:
    async with sem:
        started = time.perf_counter()
        try:
            response = await client.get(url)
            return time.perf_counter() - started, response.status_code == 200
        except httpx.HTTPError:
            return time.perf_counter() - started, False


async def run(base_url: str, total: int, concurrency: int) -> int:
    url = base_url.rstrip("/") + "/api/v1/health"
    sem = asyncio.Semaphore(max(1, concurrency))
    async with httpx.AsyncClient(timeout=10.0) as client:
        results = await asyncio.gather(*(_one(client, url, sem) for _ in range(total)))
    latencies = sorted(result[0] for result in results)
    failures = sum(1 for result in results if not result[1])
    if not latencies:
        print("no requests executed")
        return 2
    p95 = latencies[min(len(latencies) - 1, int(len(latencies) * 0.95))]
    print(f"requests={len(results)} failures={failures}")
    print(f"p50_ms={statistics.median(latencies) * 1000:.1f}")
    print(f"p95_ms={p95 * 1000:.1f}")
    print(f"max_ms={latencies[-1] * 1000:.1f}")
    return 0 if failures == 0 else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Health-endpoint load smoke.")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--requests", type=int, default=200)
    parser.add_argument("--concurrency", type=int, default=20)
    args = parser.parse_args()
    return asyncio.run(run(args.base_url, args.requests, args.concurrency))


if __name__ == "__main__":
    raise SystemExit(main())
