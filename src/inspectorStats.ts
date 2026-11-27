import { DataPb, Inspector } from "@preventicus/pcore"

/** Header statistics of pcore data, shown above the JSON. */
export type InspectorStats = {
  firstTimeStamp: number
  lastTimeStamp: number
  numberOfElements: number
  numberOfSections: number
  meanSampleRate: string
}

export function computeInspectorStats(dataPb: DataPb): InspectorStats {
  const firstTimeStamp = Inspector.getFirstUnixTimestamp(dataPb)
  const lastTimeStamp = Inspector.getLastUnixTimestamp(dataPb)
  const numberOfElements = Inspector.getNumberOfElements(dataPb)
  const numberOfSections = Inspector.getNumberOfSections(dataPb)

  let meanSampleRate = 0
  const timeDiffMs = lastTimeStamp - firstTimeStamp
  if (timeDiffMs > 0) {
    meanSampleRate = numberOfElements / (timeDiffMs / 1000)
  }

  return { firstTimeStamp, lastTimeStamp, numberOfElements, numberOfSections, meanSampleRate: meanSampleRate.toFixed(2) }
}

/** Formats a unix timestamp in milliseconds as local time `YYYY-MM-DD hh:mm:ss.SSS`. */
export function formatDateTime(unixMs: number): string {
  const date = new Date(unixMs)
  const pad = (n: number, length = 2) => n.toString().padStart(length, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}
