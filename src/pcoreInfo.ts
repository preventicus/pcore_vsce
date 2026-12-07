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

import { AccelerometerType, Color, DataDecompressor, DataPb, getValues, Sensor, Version } from "@preventicus/pcore"
import { computeInspectorStats, InspectorStats } from "./inspectorStats"

/** A section of the timestamps: consecutive timestamps with a constant interval. */
export type SectionInfo = {
  start: number
  end: number
  numberOfElements: number
  intervalMs: number
}

export type SensorInfo = {
  /** The sensor type, e.g. "Photoplethysmograph". */
  type: string
  /** The fields of the sensor type, e.g. "wavelength 940 nm, channel 0". */
  details: string
  valuesType: "int" | "double" | "none"
  numberOfValues: number
  min?: number
  max?: number
  mean?: number
}

export type DeviceInfo = {
  name: string
  manufacturer: string
  id: string
  firmwareVersion?: string
}

/** Everything the info panel shows about pcore data. */
export type PcoreInfo = InspectorStats & {
  durationMs: number
  /** Offset of the recording's local time to UTC in minutes, from the metadata (0 without metadata). */
  timezoneOffsetMin: number
  pcoreVersion?: string
  /** The oldest pcore version whose implementations read the data (since pcore 2.2.0). */
  minReaderVersion?: string
  device?: DeviceInfo
  sections: SectionInfo[]
  sensors: SensorInfo[]
}

/**
 * Collects the information about valid pcore data, e.g. as returned by `Converter.convertFromJson`.
 * The sections are read from the compressed timestamps; the sensor values are decompressed for their statistics.
 */
export function computePcoreInfo(dataPb: DataPb): PcoreInfo {
  const stats = computeInspectorStats(dataPb)
  const metadata = dataPb.metadata
  const device = metadata?.device
  return {
    ...stats,
    durationMs: stats.lastTimeStamp - stats.firstTimeStamp,
    timezoneOffsetMin: metadata?.timezoneOffsetMin ?? 0,
    pcoreVersion: formatVersion(metadata?.pcoreVersion),
    minReaderVersion: formatVersion(metadata?.minReaderVersion),
    device: device && {
      name: device.name,
      manufacturer: device.manufacturer,
      id: device.id,
      firmwareVersion: formatVersion(device.firmwareVersion)
    },
    sections: computeSections(dataPb),
    sensors: DataDecompressor.decompress(dataPb).sensors.map(computeSensorInfo)
  }
}

function computeSections(dataPb: DataPb): SectionInfo[] {
  const container = dataPb.compressedTimestampsContainer
  if (!container) {
    return []
  }
  // Same arithmetic as the library's TimestampsDecompressor: each outer duration is the distance from the start
  // of the previous section (or from the first timestamp), each inner duration the interval within the section.
  const sections: SectionInfo[] = []
  let start = container.firstUnixTimestampMs
  container.sectionsSizes.forEach((numberOfElements, i) => {
    start += container.outerSectionsDurationsMs[i]
    const intervalMs = container.innerSectionsDurationsMs[i]
    sections.push({ start, end: start + (numberOfElements - 1) * intervalMs, numberOfElements, intervalMs })
  })
  return sections
}

function computeSensorInfo(sensor: Sensor): SensorInfo {
  const values = getValues(sensor) ?? []
  const info: SensorInfo = {
    ...describeSensorType(sensor),
    valuesType: sensor.values.oneofKind === "intValuesContainer" ? "int" : sensor.values.oneofKind === "doubleValuesContainer" ? "double" : "none",
    numberOfValues: values.length
  }
  if (values.length > 0) {
    let min = values[0]
    let max = values[0]
    let sum = 0
    // A loop instead of Math.min(...values), which fails for very long arrays.
    for (const value of values) {
      min = Math.min(min, value)
      max = Math.max(max, value)
      sum += value
    }
    Object.assign(info, { min, max, mean: sum / values.length })
  }
  return info
}

function describeSensorType(sensor: Sensor): { type: string, details: string } {
  const type = sensor.type
  switch (type.oneofKind) {
      case "photoplethysmograph": {
        const light = type.photoplethysmograph.light
        const lightText = light.oneofKind === "wavelengthNm" ? `wavelength ${light.wavelengthNm} nm`
          : light.oneofKind === "color" ? `color ${Color[light.color] ?? light.color}`
            : "no light"
        return { type: "Photoplethysmograph", details: `${lightText}, channel ${type.photoplethysmograph.channel}` }
      }
      case "accelerometer":
        return {
          type: "Accelerometer",
          details: `${AccelerometerType[type.accelerometer.type] ?? type.accelerometer.type}, channel ${type.accelerometer.channel}`
        }
      case "electrocardiogram":
        return { type: "Electrocardiogram", details: `channel ${type.electrocardiogram.channel}` }
      default:
        return { type: "No sensor type", details: "" }
  }
}

function formatVersion(version: Version | undefined): string | undefined {
  return version && `${version.major}.${version.minor}.${version.patch}`
}
