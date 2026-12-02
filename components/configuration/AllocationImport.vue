<script setup lang="ts">
import { reactive } from 'vue'
import { useAllocationImport } from '../../hooks/useAllocationImport'
import { feText } from '../../shared/i18n'
import type { Option } from '../../shared/types'

const props = defineProps<{ projects: Option[] }>()
const emit = defineEmits<{ changed: [] }>()
const vm = reactive(useAllocationImport(() => props.projects, () => emit('changed')))
</script>

<template>
  <j-permission-button hasPermission="facility/Configuration/Devices:save" @click="vm.open">
    <AIcon type="ImportOutlined" /> {{ feText('allocationImport') }}
  </j-permission-button>
  <a-modal :open="vm.opened" :title="feText('allocationImport')" :mask-closable="false"
    :closable="!vm.busy" :keyboard="!vm.busy" @cancel="vm.close">
    <a-form layout="vertical">
      <a-form-item :label="feText('profileDownload')">
        <a-button :disabled="vm.busy" @click="vm.download">
          <AIcon type="DownloadOutlined" /> {{ feText('allocationWorkbook') }}
        </a-button>
        <div class="allocation-import-hint">{{ feText('allocationImportHint') }}</div>
      </a-form-item>
      <a-form-item :label="feText('profileChoose')" required>
        <a-upload accept=".xlsx" :max-count="1" :disabled="vm.busy" :before-upload="vm.choose"
          :file-list="vm.file ? [{ uid: 'allocation', name: vm.file.name, status: 'done' }] : []"
          @remove="vm.choose()">
          <a-button :disabled="vm.busy"><AIcon type="UploadOutlined" /> {{ feText('profileChoose') }}</a-button>
        </a-upload>
      </a-form-item>
    </a-form>
    <a-alert v-if="vm.error" type="error" show-icon :message="vm.error" />
    <template #footer>
      <a-button :disabled="vm.busy" @click="vm.close">{{ feText('cancel') }}</a-button>
      <j-permission-button hasPermission="facility/Configuration/Devices:save" type="primary"
        :loading="vm.busy" :disabled="!vm.file || vm.busy" @click="vm.submit">{{ feText('profileConfirm') }}</j-permission-button>
    </template>
  </a-modal>
</template>

<style scoped>
.allocation-import-hint { margin-top: 8px; color: var(--ink-3); }
</style>
