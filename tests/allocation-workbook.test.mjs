import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { build } = createRequire(new URL('../../../package.json', import.meta.url))('esbuild')
const ExcelJS = require('exceljs')
const source = new URL('../utils/allocationWorkbook.ts', import.meta.url)
const { fileURLToPath } = await import('node:url')
const bundled = await build({ entryPoints: [fileURLToPath(source)], bundle: true, write: false,
  platform: 'node', format: 'cjs', external: ['exceljs'] })
const module = { exports: {} }
new Function('require', 'module', 'exports', bundled.outputFiles[0].text)(require, module, module.exports)
const { createAllocationWorkbook, readAllocationWorkbook } = module.exports
const projects = [{ value: 'a', label: '项目甲' }, { value: 'b', label: '项目乙' }]
const devices = [
  { id: 'd1', cloudDeviceId: '2128004961710280704', version: 2, name: '原燃气表', projectId: 'a', assetMeterType: 'gas' },
  { id: 'd2', cloudDeviceId: 'd2', version: 0, name: '待配置设备' }
]
const buffer = data => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)

test('设备归属模板包含全部设备、预填值和两个下拉，空能源转换为普通设备', async () => {
  const bytes = await createAllocationWorkbook(devices, projects)
  assert.deepEqual(await readAllocationWorkbook(buffer(bytes)), [])
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(bytes)
  const sheet = workbook.worksheets[0]
  assert.equal(sheet.getCell('B2').value, devices[0].cloudDeviceId)
  assert.equal(sheet.getCell('E2').value, '燃气')
  assert.equal(sheet.getCell('D3').dataValidation.formulae[0], 'AllocationProjects')
  assert.equal(sheet.getCell('E3').dataValidation.formulae[0], '"水,电,燃气"')
  assert.equal(sheet.getCell('E3').dataValidation.allowBlank, true)
  sheet.getCell('E2').value = null
  sheet.getCell('D3').value = '项目乙'
  assert.deepEqual(await readAllocationWorkbook(buffer(await workbook.xlsx.writeBuffer())), [
    { rowNumber: 2, allocation: { id: 'd1', version: 2, projectId: 'a', meterType: 'device' } },
    { rowNumber: 3, allocation: { id: 'd2', version: 0, projectId: 'b', meterType: 'device' } }
  ])
  sheet.getCell('E3').value = '蒸汽'
  await assert.rejects(readAllocationWorkbook(buffer(await workbook.xlsx.writeBuffer())), /第 3 行.*能源类型/)
})
