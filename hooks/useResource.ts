import { feText } from '../shared/i18n'
import { clone, display } from '../shared/types'
import { validateEnergyForm } from '../shared/energyValidation'
import { computed, ref, reactive, watch, onMounted } from 'vue'
import { message } from 'ant-design-vue'
import { facility } from '../api'
import type { CheckItem, Entity, FormValues, FormValue, Option, Organization, Resource } from '../shared/types'
import { messageOf } from '../shared/types'
import { usePlanReferences } from './usePlanReferences'
import { defaultRule } from '../shared/cycle/editor'
import { useResourceQuery } from './useResourceQuery'
import { normalizeCheckItems, validateCheckItems } from './useCheckItems'
const organizationOptions = (nodes: Organization[]): Option[] => nodes.flatMap(node => [
  { value: node.id, label: node.name || node.id, parentId: node.parentId,
    selectable: node.organizationType?.value === 'external', disabled: node.organizationType?.value !== 'external' },
  ...organizationOptions(node.children || [])
])
/** 请求、选项联动和提交集中于hook，过期列表响应不会覆盖新筛选。 */
export function useResource(resource: () => Resource, kind?: string, managed = false) {
  const query = useResourceQuery(resource, kind, managed)
  const { projectId, error, refresh } = query
  const syncing = ref(false)
  const currentUserId = ref('')
  const saving = ref(false),
    opened = ref(false),
    detail = ref<Entity>(),
    form = reactive<FormValues>({}),
    options = reactive<Record<string, Option[]>>({}),
    previewRows = ref<
      { propertyId: string; time: number; raw: string; normalized?: number | string; unit: string; error?: string }[]
    >([]),
    templateId = ref<string>()
  const references = usePlanReferences(resource, form, opened, options, error)
  const meterTypes = new Map<string, FormValue>()
  const formFields = computed(() => resource().fields.map(field =>
    resource().path === 'energy/mappings' && field.key === 'deviceId' && form.deviceId &&
      !(options.devices || []).some(row => row.value === form.deviceId)
      ? { ...field, options: [...(options.devices || []), { value: String(form.deviceId), label: String(form.name || feText('historicalMeterDevice')), disabled: true }] } :
    (resource().path === 'energy/mappings' && field.key === 'energyType') ||
    (['standards', 'cycles', 'plans'].includes(resource().path) && field.key === 'kind' && kind)
      ? { ...field, disabled: true } : field))
  let optionGeneration = 0
  const loadOptions = async () => {
    const ticket = ++optionGeneration
    try {
      if (resource().path === 'energy/replacements') currentUserId.value = (await facility.context()).userId
      const sources = new Set([
        'projects',
        ...resource()
          .fields.map((field) => field.source)
          .filter((value): value is string => !!value && value !== 'properties')
      ])
      await Promise.all(
        [...sources].map(async (source) => {
          if (resource().path === 'plans' && ['standards', 'cycles', 'groups', 'employees'].includes(source)) return
          if (resource().path === 'groups' && source === 'devices') return
          if (source === 'organizations') {
            options[source] = organizationOptions(await facility.options<Organization>(source))
            return
          }
          const items = ['projects', 'employees'].includes(source)
            ? await facility.options(source)
            : (await facility.query(source, { pageSize: 200, ...(resource().path === 'energy/mappings' && source === 'devices'
              ? { terms: [{ column: 'energyEnabled', value: true }, { column: 'syncState', value: 'active' },
                  { column: 'meterType', termType: 'in', value: ['water', 'electricity', 'gas'] }] } : {}) })).data
          if (ticket !== optionGeneration) return
          options[source] = items.map((row) => ({ value: row.id, label: row.name || row.id }))
          if (source === 'devices' && resource().path === 'energy/mappings') {
            meterTypes.clear()
            for (const row of items) meterTypes.set(row.id, row.meterType as FormValue)
            const meterType = meterTypes.get(String(form.deviceId))
            if (meterType) form.energyType = meterType
          }
          if (source === 'projects' && resource().path === 'devices' && projectId.value && !options.projects.some(row => row.value === projectId.value)) projectId.value = undefined
        })
      )
    } catch (e) {
      error.value = messageOf(e)
    }
  }
  const edit = (row?: Entity) => {
    Object.keys(form).forEach((key) => delete form[key])
    Object.assign(form, clone(row || resource().defaults || {}))
    if (resource().path === 'cycles' && !form.rule) form.rule = defaultRule()
    if (resource().path === 'standards') form.checkItems = normalizeCheckItems((form.checkItems as CheckItem[]) || [])
    if (kind && resource().path !== 'groups') form.kind = kind
    if (!row && projectId.value) form.projectId = projectId.value
    previewRows.value = []
    opened.value = true
    // 每次打开重取候选，设备停用后不继续使用页面初始化时的旧列表；原设备仅回显。
    if (resource().path === 'energy/mappings') { options.devices = []; void loadOptions(); void loadTemplates() }
  }
  const change = (key: string, value: FormValue) => {
    if (['standards', 'cycles', 'plans'].includes(resource().path) && key === 'kind' && kind) return
    if (resource().path === 'groups' && key === 'projectId' && form.projectId !== value) form.deviceIds = []
    if (resource().path === 'energy/mappings' && key === 'deviceId' && form.deviceId !== value) {
      form.energyType = meterTypes.get(String(value))
    }
    if (resource().path === 'plans' && ['projectId', 'kind'].includes(key) && form[key] !== value) {
      for (const field of ['standardId', 'cycleId', 'reviewerId']) form[field] = undefined
      form.groupIds = []
    }
    form[key] = value
  }
  const metadata = async (key: string) => {
    try {
      const result = await facility.get<{ properties: { id: string; name: string }[] }>(
        'devices/' + encodeURIComponent(key) + '/metadata'
      )
      options.properties = result.properties.map((p) => ({ value: p.id, label: p.name + ' (' + p.id + ')' }))
    } catch (e) {
      error.value = messageOf(e)
    }
  }
  watch(
    () => form.deviceId,
    (key) => {
      options.properties = []
      if (typeof key === 'string' && key) void metadata(key)
    }
  )
  const loadTemplates = async () => {
    try {
      const result = await facility.query('energy/mappings', { pageSize: 200 })
      options.templates = result.data.map((row) => ({
        value: row.id,
        label: (row.name || row.id) + ' · ' + display(row.energyType)
      }))
      mappingTemplates.value = result.data
    } catch (e) {
      error.value = messageOf(e)
    }
  }
  const mappingTemplates = ref<Entity[]>([])
  const applyTemplate = () => {
    const template = mappingTemplates.value.find((row) => row.id === templateId.value)
    if (!template) return
    const device = options.devices.find((row) => row.value === form.deviceId)
    if (!device) {
      error.value = feText('selectADeviceFirst')
      return
    }
    if (template.energyType !== form.energyType) {
      error.value = feText('allocationTemplateMismatch')
      return
    }
    form.metrics = clone(template.metrics) as FormValue
    form.usagePropertyId = template.usagePropertyId as FormValue
    form.staleAfterSeconds = template.staleAfterSeconds as FormValue
    previewRows.value = []
  }
  const preview = async () => {
    if (!form.deviceId) {
      error.value = feText('selectADeviceFirst')
      return
    }
    saving.value = true
    error.value = ''
    try {
      previewRows.value = await facility.post(
        'energy/preview/' + encodeURIComponent(String(form.deviceId)),
        form.metrics
      )
    } catch (e) {
      error.value = messageOf(e)
    } finally {
      saving.value = false
    }
  }
  const save = async () => {
    if (saving.value) return
    saving.value = true
    error.value = ''
    try {
      for (const field of formFields.value) if (field.required && (form[field.key] == null || (typeof form[field.key] === 'string' && !String(form[field.key]).trim()) || (Array.isArray(form[field.key]) && !(form[field.key] as unknown[]).length))) throw Error(feText('pleaseEnter') + field.label)
      if (resource().path === 'rules' && ['usage', 'balance', 'instant', 'stale', 'reading-anomaly', 'state'].includes(String(form.ruleType)) && !form.propertyId) {
        throw Error(feText('pleaseEnter') + resource().fields.find(field => field.key === 'propertyId')?.label)
      }
      const energyFailure = validateEnergyForm(resource().path, form)
      if (energyFailure) throw Error(energyFailure)
      const payload = { ...form }
      if (kind && ['standards', 'cycles', 'plans'].includes(resource().path)) payload.kind = kind
      if (resource().path === 'standards') {
        payload.checkItems = normalizeCheckItems((form.checkItems as CheckItem[]) || [])
        const failure = validateCheckItems(payload.checkItems)
        if (failure) throw Error(failure)
      }
      if (resource().path === 'plans') {
        if (Number(form.endTime) <= Number(form.startTime)) throw Error(feText('planDatesRequired'))
        payload.assigneeId = undefined
        payload.followUserId = undefined
        payload.mode = undefined
        payload.externalOrganizationId = undefined
      }
      await facility.save(resource().path, payload)
      opened.value = false
      await refresh()
    } catch (e) {
      error.value = messageOf(e)
    } finally {
      saving.value = false
    }
  }
  const sync = async () => {
    if (syncing.value) return
    syncing.value = true
    error.value = ''
    try {
      const result = await facility.syncConfigured()
      await refresh()
      if (!result.projects) message.info(feText('syncNoConfigurations'))
      else {
        const summary = `${feText('syncInserted')} ${result.inserted}，${feText('syncUpdated')} ${result.updated}，${feText('syncFailed')} ${result.failed}`
        if (result.failed) error.value = [summary, ...result.failures].join('；')
        else message.success(summary)
      }
    } catch (e) {
      error.value = messageOf(e)
    } finally { syncing.value = false }
  }
  const command = async (row: Entity, action: string) => {
    if (saving.value) return
    saving.value = true
    error.value = ''
    try {
      if (['enable', 'disable'].includes(action) && resource().fields.some(field => field.key === 'enabled')) {
        // Use the same versioned save contract as editing; never change the row before the server accepts it.
        await facility.save(resource().path, { ...row, enabled: action === 'enable' })
        message.success(feText(action === 'enable' ? 'configurationEnabled' : 'configurationDisabled'))
      }
      // Preserve the selected device alert as the fault's source; the server validates its ownership.
      else if (action === 'fault' && resource().path === 'alerts') {
        const description = window.prompt(feText('enterFaultDescription'))?.trim()
        if (!description) return
        await facility.save('faults', {
          name: feText('energyAlertFault'),
          deviceId: row.deviceId,
          description,
          sourceType: 'alert',
          sourceId: row.id
        })
        message.success(feText('faultRegistered'))
      }
      else if (['alerts', 'alerts/plans'].includes(resource().path))
        await facility.post('alerts/' + row.id + '/handle', {
          version: row.version,
          state: action,
          comment: feText('processedByAdministrator')
        })
      else if (['alerts/notifications', 'alerts/plans/notifications'].includes(resource().path))
        await facility.post('alerts/notifications/' + row.id + '/retry')
      else if (resource().path === 'energy/readings' || resource().path === 'energy/replacements')
        await facility.post(resource().path + '/' + row.id + '/review', {
          version: row.version,
          approve: action === 'approve'
        })
      else if (resource().path === 'energy/mappings') await facility.post('energy/collect/' + row.deviceId)
      else if (resource().path === 'tasks' && action === 'close')
        await facility.action(row.id, 'close', { version: row.version })
      else if (resource().path === 'faults')
        await facility.post('faults/' + row.id + '/' + action, {
          version: row.version,
          comment: window.prompt(feText('enterProcessingNotes')) || ''
        })
      await refresh()
    } catch (e) {
      error.value = messageOf(e)
    } finally {
      saving.value = false
    }
  }
  const remove = async (row: Entity) => {
    try {
      await facility.remove(resource().path, row)
      await refresh()
    } catch (e) {
      error.value = messageOf(e)
    }
  }
  onMounted(() => {
    void loadOptions()
  })
  return {
    ...query,
    currentUserId,
    ...references,
    saving,
    opened,
    detail,
    form,
    formFields,
    options,
    previewRows,
    templateId,
    applyTemplate,
    preview,
    refresh,
    edit,
    change,
    save,
    sync,
    syncing,
    command,
    remove
  }
}
