import { ref } from 'vue'
import { message } from 'ant-design-vue'
import { meterApi } from '../api/meterBilling'
import { feText } from '../shared/i18n'
import { messageOf, type Option } from '../shared/types'
import { createAllocationWorkbook, readAllocationWorkbook } from '../utils/allocationWorkbook'

export function useAllocationImport(projects: () => Option[], changed: () => void) {
  const opened = ref(false), busy = ref(false), file = ref<File>(), error = ref('')
  const open = () => { opened.value = true; file.value = undefined; error.value = '' }
  const close = () => { if (!busy.value) opened.value = false }
  const choose = (value?: File) => {
    if (busy.value) return false
    error.value = ''
    file.value = undefined
    if (value && (!/\.xlsx$/i.test(value.name) || value.size > 5 * 1024 * 1024)) error.value = feText('profileBadFile')
    else file.value = value
    return false
  }
  const download = async () => {
    if (busy.value) return
    busy.value = true; error.value = ''
    try {
      const devices = await meterApi.allocationTemplate()
      if (!devices.length) throw Error(feText('profileNoDevices'))
      const data = await createAllocationWorkbook(devices, projects())
      const url = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const link = document.createElement('a')
      link.href = url; link.download = feText('allocationWorkbook') + '.xlsx'; link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      changed()
    } catch (cause) { error.value = messageOf(cause) }
    finally { busy.value = false }
  }
  const submit = async () => {
    if (busy.value || !file.value) return
    busy.value = true; error.value = ''
    try {
      const rows = await readAllocationWorkbook(await file.value.arrayBuffer())
      if (!rows.length) throw Error(feText('allocationImportNoChanges'))
      const count = await meterApi.importAllocations(rows)
      opened.value = false
      changed()
      message.success(feText('allocationImported').replace('{count}', String(count)))
    } catch (cause) { error.value = messageOf(cause) }
    finally { busy.value = false }
  }
  return { opened, busy, file, error, open, close, choose, download, submit }
}
