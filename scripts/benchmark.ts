import { getLightpandaHttpOrigin } from '../fixtures/lightpanda-endpoint'

const KIBIBYTES_IN_MEGABYTE = 1024
const RSS_SAMPLE_INTERVAL_MS = 100
const BENCHMARK_PROJECTS = ['chromium', 'lightpanda'] as const

type BenchmarkProject = (typeof BENCHMARK_PROJECTS)[number]

type ProcessRow = {
  pid: number
  parentPid: number
  rssKb: number
}

type BenchmarkResult = {
  project: BenchmarkProject
  durationMs: number
  maxRssMb: number
  exitCode: number
}

const getLightpandaVersionUrl = (): string =>
  new URL('/json/version', getLightpandaHttpOrigin()).href

const getLightpandaPort = (): string => {
  const origin = getLightpandaHttpOrigin()
  if (origin.port) {
    return origin.port
  }

  return origin.protocol === 'https:' ? '443' : '80'
}

const assertLightpandaReady = async (): Promise<void> => {
  const versionUrl = getLightpandaVersionUrl()

  try {
    const response = await fetch(versionUrl)
    if (!response.ok) {
      throw new Error(`Lightpanda responded with ${response.status}`)
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(
      `Lightpanda is not ready at ${versionUrl} (${reason}). Start it with: lightpanda serve --host 127.0.0.1 --port 9222`
    )
  }
}

const readProcessTable = async (): Promise<ProcessRow[]> => {
  const processHandle = Bun.spawn(['ps', '-ax', '-o', 'pid=,ppid=,rss='], {
    stdout: 'pipe',
    stderr: 'ignore',
  })
  const output = await new Response(processHandle.stdout).text()
  await processHandle.exited

  return output
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter((columns) => columns.length === 3)
    .map(([pid, parentPid, rssKb]) => ({
      pid: Number(pid),
      parentPid: Number(parentPid),
      rssKb: Number(rssKb),
    }))
}

const collectTreeRssKb = (rows: ProcessRow[], rootPids: number[]): number => {
  const childrenByParent = new Map<number, ProcessRow[]>()
  for (const row of rows) {
    const siblings = childrenByParent.get(row.parentPid) ?? []
    siblings.push(row)
    childrenByParent.set(row.parentPid, siblings)
  }

  const visited = new Set<number>()
  const stack = [...rootPids]
  let totalRssKb = 0

  while (stack.length > 0) {
    const pid = stack.pop()
    if (pid === undefined || visited.has(pid)) {
      continue
    }

    visited.add(pid)
    const row = rows.find((processRow) => processRow.pid === pid)
    if (row) {
      totalRssKb += row.rssKb
    }

    for (const child of childrenByParent.get(pid) ?? []) {
      stack.push(child.pid)
    }
  }

  return totalRssKb
}

const findListeningPids = async (port: string): Promise<number[]> => {
  const processHandle = Bun.spawn(['lsof', '-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], {
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const output = await new Response(processHandle.stdout).text()
  const errorOutput = await new Response(processHandle.stderr).text()
  await processHandle.exited

  const pids = output
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((pid) => Number(pid))
    .filter((pid) => Number.isInteger(pid))

  if (pids.length === 0) {
    const detail = errorOutput.trim()
    throw new Error(
      `No process is listening on TCP port ${port}. Peak RSS would omit the Lightpanda server.${detail ? ` ${detail}` : ''}`
    )
  }

  return pids
}

const samplePeakRssMb = async (
  rootPid: number,
  extraRootPids: number[],
  isRunning: () => boolean
): Promise<number> => {
  let peakRssKb = 0

  while (isRunning()) {
    const rows = await readProcessTable()
    peakRssKb = Math.max(peakRssKb, collectTreeRssKb(rows, [rootPid, ...extraRootPids]))
    await Bun.sleep(RSS_SAMPLE_INTERVAL_MS)
  }

  const rows = await readProcessTable()
  peakRssKb = Math.max(peakRssKb, collectTreeRssKb(rows, [rootPid, ...extraRootPids]))
  return peakRssKb / KIBIBYTES_IN_MEGABYTE
}

const runProjectBenchmark = async (project: BenchmarkProject): Promise<BenchmarkResult> => {
  const extraRootPids = project === 'lightpanda' ? await findListeningPids(getLightpandaPort()) : []
  const startedAt = performance.now()
  const processHandle = Bun.spawn(
    ['bunx', 'playwright', 'test', `--project=${project}`, '--reporter=dot'],
    {
      stdout: 'inherit',
      stderr: 'inherit',
    }
  )

  let isRunning = true
  const peakRssPromise = samplePeakRssMb(processHandle.pid, extraRootPids, () => isRunning)
  const exitCode = await processHandle.exited
  isRunning = false

  return {
    project,
    durationMs: performance.now() - startedAt,
    maxRssMb: await peakRssPromise,
    exitCode,
  }
}

const formatDuration = (durationMs: number): string => `${(durationMs / 1000).toFixed(2)}s`

const printResults = (results: BenchmarkResult[]): void => {
  console.log('\nLightpanda vs Chromium')
  console.log('project      duration    peak RSS    status')

  for (const result of results) {
    const status = result.exitCode === 0 ? 'passed' : `failed (${result.exitCode})`
    console.log(
      `${result.project.padEnd(12)} ${formatDuration(result.durationMs).padEnd(11)} ${`${result.maxRssMb.toFixed(1)} MB`.padEnd(11)} ${status}`
    )
  }
}

const main = async (): Promise<void> => {
  try {
    await assertLightpandaReady()

    const results: BenchmarkResult[] = []
    for (const project of BENCHMARK_PROJECTS) {
      console.log(`\nRunning ${project} suite...`)
      results.push(await runProjectBenchmark(project))
    }

    printResults(results)

    if (results.some((result) => result.exitCode !== 0)) {
      process.exit(1)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(message)
    process.exit(1)
  }
}

await main()
