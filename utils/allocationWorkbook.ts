import { feText } from '../shared/i18n'
import type { AllocatedDevice, AllocationImportRow, MeterType } from '../shared/meterBilling'
import type { Option } from '../shared/types'
import { styleHeader, textCell } from './deviceProfileWorkbook'
import { allocationEnergyLabel as energyLabel } from '../shared/allocationEnergy'

const catalogLimit = 20000
const types = ['water', 'electricity', 'gas'] as const
const headers = () => [feText('deviceName'), feText('deviceCode'), feText('productName'),
  feText('project'), feText('energyType'), '_device', '_version', '_project', '_energy']
const excel = async () => (await import('exceljs')).default

export async function createAllocationWorkbook(devices: AllocatedDevice[], projects: Option[]) {
  const ExcelJS = await excel()
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(feText('deviceAllocation'), { views: [{ state: 'frozen', ySplit: 1 }] })
  const references = workbook.addWorksheet('_projects', { state: 'veryHidden' })
  const labels = new Map<string, number>()
  for (const project of projects) labels.set(project.label.trim(), (labels.get(project.label.trim()) ?? 0) + 1)
  const byId = new Map(projects.map(({ value, label }) => [
    String(value), labels.get(label.trim()) === 1 ? label.trim() : `${label.trim()} (${value})`
  ]))
  for (const [id, label] of byId) references.addRow([label, id])
  if (projects.length) workbook.definedNames.add(`'_projects'!$A$1:$A$${projects.length}`, 'AllocationProjects')
  sheet.columns = headers().map((header, index) => ({ header, width: index === 3 ? 34 : 24,
    hidden: index >= 5, style: { numFmt: '@' } }))
  styleHeader(sheet.getRow(1))
  sheet.autoFilter = `A1:E${devices.length + 1}`
  for (const device of devices) {
    const project = device.projectId ? byId.get(device.projectId) ?? device.projectName ?? device.projectId : ''
    const type = device.meterType ?? device.assetMeterType
    const energy = type && type !== 'device' ? energyLabel(type) : ''
    const row = sheet.addRow([device.name, device.cloudDeviceId, device.productName, project, energy,
      device.id, String(device.version), project, energy])
    if (projects.length) row.getCell(4).dataValidation = { type: 'list', allowBlank: true,
      showErrorMessage: true, errorStyle: 'stop', formulae: ['AllocationProjects'] }
    row.getCell(5).dataValidation = { type: 'list', allowBlank: true,
      showErrorMessage: true, errorStyle: 'stop', formulae: [`"${types.map(energyLabel).join(',')}"`] }
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer())
}

export async function readAllocationWorkbook(buffer: ArrayBuffer): Promise<AllocationImportRow[]> {
  const ExcelJS = await excel()
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer)
  const [sheet] = workbook.worksheets
  const references = workbook.getWorksheet('_projects')
  const columns = headers()
  if (!sheet || !references || sheet.columnCount !== columns.length ||
    columns.some((label, index) => textCell(sheet.getRow(1).getCell(index + 1).value) !== label))
    throw Error(feText('profileBadTemplate'))
  if (sheet.rowCount > catalogLimit + 1 || references.rowCount > catalogLimit)
    throw Error(feText('allocationImportLimit'))
  const projects = new Map<string, string>()
  references.eachRow(row => projects.set(textCell(row.getCell(1).value), textCell(row.getCell(2).value)))
  const energyTypes = new Map(types.map(type => [energyLabel(type), type]))
  const seen = new Set<string>(), rows: AllocationImportRow[] = []
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1 || !row.hasValues) return
    const cell = (index: number) => textCell(row.getCell(index).value)
    try {
      const project = cell(4), energy = cell(5)
      const id = cell(6), versionText = cell(7), version = Number(versionText)
      const previousProject = cell(8), previousEnergy = cell(9)
      if (!id || !/^\d+$/.test(versionText) || !Number.isSafeInteger(version)) throw Error(feText('profileIdentity'))
      if (seen.has(id)) throw Error(feText('profileDuplicate'))
      seen.add(id)
      if (project === previousProject && energy === previousEnergy) return
      const projectId = projects.get(project)
      if (!projectId) throw Error(feText('allocationImportProject'))
      const meterType: MeterType | undefined = energy ? energyTypes.get(energy) : 'device'
      if (meterType === undefined) throw Error(feText('allocationImportType'))
      rows.push({ rowNumber, allocation: { id, version, projectId,
        meterType: energy !== previousEnergy || !previousProject ? meterType : undefined } })
    } catch (cause) {
      throw Error(feText('allocationImportRow').replace('{row}', String(rowNumber)) + ' ' +
        (cause instanceof Error ? cause.message : feText('profileBadTemplate')))
    }
  })
  return rows
}
