/*

Created by Steve Merschel 2026

Copyright © 2026 PREVENTICUS GmbH

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software without
   specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

*/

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
