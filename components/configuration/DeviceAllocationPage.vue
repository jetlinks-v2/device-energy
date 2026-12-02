<script setup lang="ts">
import { reactive, ref, computed } from 'vue'
import ConditionFilter, { type ConditionFilterTerm, type ConditionFilterField } from '@jetlinks-web-core/components/ConditionFilter'
import { useDeviceConfiguration } from '../../hooks/useDeviceConfiguration'
import { feText } from '../../shared/i18n'
import { time } from '../../shared/types'
import type { AllocatedDevice, MeterType } from '../../shared/meterBilling'
import { allocationEnergyLabel } from '../../shared/allocationEnergy'
import AllocationImport from './AllocationImport.vue'
const vm = reactive(useDeviceConfiguration()), filters = ref<ConditionFilterTerm[]>([])
const energyOptions = computed(() => (['water', 'electricity', 'gas'] as const)
  .map(value => ({ value, label: allocationEnergyLabel(value) })))
const fields: ConditionFilterField[] = [
  { title: feText('deviceName'), dataIndex: 'name', search: { type: 'string' } },
  { title: feText('deviceCode'), dataIndex: 'cloudDeviceId', search: { type: 'string' } },
  { title: feText('productName'), dataIndex: 'productName', search: { type: 'string' } }
]
const columns = computed(() => [
  { title: feText('deviceName'), dataIndex: 'name', width: 180, ellipsis: true },
  { title: feText('deviceCode'), dataIndex: 'cloudDeviceId', width: 180, ellipsis: true },
  { title: feText('productName'), dataIndex: 'productName', width: 150, ellipsis: true },
  { title: feText('project'), dataIndex: 'projectName', width: 170 },
  { title: feText('energyType'), key: 'energyType', scopedSlots: true, width: 100 },
  { title: feText('configurationState'), key: 'configuration', scopedSlots: true, width: 120 },
  { title: feText('allocationSince'), dataIndex: 'allocationSince', key: 'effective', scopedSlots: true, width: 180 },
  { title: feText('actions'), key: 'actions', scopedSlots: true, width: 90, fixed: 'right' }
])
const select = (keys: string[], rows: AllocatedDevice[]) => { vm.selected = keys; vm.selectedRows = rows }
</script>
<template>
  <section class="facility-page facility-resource-page">
    <a-alert v-if="vm.error" :message="vm.error" type="error" show-icon closable @close="vm.error = ''" />
    <a-alert v-if="vm.listError" :message="vm.listError" type="error" show-icon>
      <template #action><a-button size="small" @click="vm.retry()">{{ feText('retry') }}</a-button></template>
    </a-alert>
    <div class="facility-resource-controls--inline">
      <a-select v-model:value="vm.projectId" :options="vm.projects" :placeholder="feText('allBusinessProjects')"
        show-search option-filter-prop="label" allow-clear class="facility-toolbar__project" />
      <ConditionFilter v-model="filters" :fields="fields" class="facility-search" @change="vm.terms = $event.filter.terms" />
      <a-tooltip :title="feText('applicationDeviceCatalogHint')">
        <j-permission-button hasPermission="facility/Configuration/Devices:sync" :loading="vm.syncing" @click="vm.sync">
          {{ feText('refreshDeviceCatalog') }}
        </j-permission-button>
      </a-tooltip>
    </div>
    <div class="facility-toolbar">
      <a-radio-group v-model:value="vm.state" button-style="solid">
        <a-radio-button value="all">{{ feText('allocationAll') }}</a-radio-button>
        <a-radio-button value="pending">{{ feText('allocationPending') }}</a-radio-button>
        <a-radio-button value="ready">{{ feText('allocationReady') }}</a-radio-button>
      </a-radio-group>
      <span v-if="vm.selected.length">{{ feText('selectedCount') }} {{ vm.selected.length }} {{ feText('itemsUnit') }}</span>
      <j-permission-button hasPermission="facility/Configuration/Devices:save" type="primary"
        :disabled="vm.loading || !vm.selected.length" @click="vm.edit()">{{ feText('batchAllocate') }}</j-permission-button>
      <AllocationImport :projects="vm.projects" @changed="vm.first" />
    </div>
    <j-pro-table row-key="id" mode="TABLE" type="PAGE" :columns="columns"
      :data-source="vm.rows" :loading="vm.loading" no-pagination :body-style="{ padding: 0 }"
      :row-selection="{ selectedRowKeys: vm.selected, onChange: select }"
      :alert-show="false" :scroll="{ x: 1050 }">
      <template #energyType="row">
        {{ allocationEnergyLabel(row.meterType ?? row.assetMeterType) }}
      </template>
      <template #effective="row">{{ time(row.allocationSince) }}</template>
      <template #configuration="row">
        <a-tag v-if="!row.projectConfirmed">{{ feText('allocationPending') }}</a-tag>
        <a-tag v-else-if="row.assetProjectId === row.projectId && (!row.meterType || row.assetMeterType === row.meterType)" color="success">{{ feText('synchronized') }}</a-tag>
        <a-tag v-else color="processing">{{ feText('pendingSynchronization') }}</a-tag>
      </template>
      <template #actions="row"><j-permission-button hasPermission="facility/Configuration/Devices:save" type="link" :disabled="vm.loading" @click="vm.edit([row])">{{ feText('allocate') }}</j-permission-button></template>
    </j-pro-table>
    <div class="allocation-pagination">
      <span aria-live="polite">{{ feText('catalogPageSize').replace('{count}', String(vm.rows.length)) }}</span>
      <a-space>
        <a-button :disabled="vm.loading || vm.pageIndex === 0" @click="vm.previous()">{{ feText('catalogPreviousPage') }}</a-button>
        <span>{{ feText('catalogPageNumber').replace('{page}', String(vm.pageIndex + 1)) }}</span>
        <a-button :disabled="vm.loading || !vm.nextCursor" @click="vm.next()">{{ feText('catalogNextPage') }}</a-button>
      </a-space>
    </div>
    <a-drawer :open="vm.opened" :title="vm.editing.length === 1 ? vm.editing[0].name : feText('batchAllocate')" :width="480" @close="vm.opened = false">
      <a-alert v-if="vm.error" :message="vm.error" type="error" show-icon class="meter-form-error" />
      <a-form layout="vertical">
        <a-form-item :label="feText('project')" required><a-select v-model:value="vm.targetProject" :options="vm.projects" show-search option-filter-prop="label" /></a-form-item>
        <a-form-item :label="feText('energyType')">
          <a-select :value="vm.targetMeterType" :options="energyOptions" allow-clear
            :placeholder="feText('allocationSelectEnergyType')"
            @update:value="value => vm.changeMeterType(value as Exclude<MeterType, 'device'> | undefined)" />
        </a-form-item>
      </a-form>
      <template #footer><a-space><j-permission-button hasPermission="facility/Configuration/Devices:save" type="primary" :loading="vm.saving" @click="vm.save">{{ feText('save') }}</j-permission-button><a-button @click="vm.opened = false">{{ feText('cancel') }}</a-button></a-space></template>
    </a-drawer>
  </section>
</template>

<style scoped>
.allocation-pagination {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 0;
}
</style>
