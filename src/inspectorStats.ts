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

/**
 * Formats a unix timestamp in milliseconds as `YYYY-MM-DD hh:mm:ss.SSS` in the time zone of the recording, given as
 * its offset to UTC in minutes (`metadata.timezoneOffsetMin`, positive east of UTC).
 */
export function formatDateTime(unixMs: number, timezoneOffsetMin: number): string {
  const date = new Date(unixMs + timezoneOffsetMin * 60_000)
  const pad = (n: number, length = 2) => n.toString().padStart(length, "0")
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} `
    + `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}.${pad(date.getUTCMilliseconds(), 3)}`
}

/** Formats an offset to UTC in minutes as `UTC+hh:mm`. */
export function formatTimezoneOffset(timezoneOffsetMin: number): string {
  const absolute = Math.abs(timezoneOffsetMin)
  const pad = (n: number) => n.toString().padStart(2, "0")
  return `UTC${timezoneOffsetMin < 0 ? "-" : "+"}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`
}
