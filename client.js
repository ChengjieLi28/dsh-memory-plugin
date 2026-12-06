/**
 * dsh-memory-plugin — browser half.
 *
 * Adds one Settings page ("Memory") that lists, adds, edits, pauses, and
 * deletes the durable memories the Host keeps in the DSH home directory.
 * The page talks to the Host half over the owner-only exact Fetch route
 * `/api/memory` on the shared `/api` channel, so it needs no Remote namespace
 * or build step. A matching navigation icon is registered into
 * `settings.section.icon`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-memory-plugin',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    /** Locale namespace owned by this plugin. */
    const NS = 'dshMemory'

    /** Host route owned by the same package's Host half; document-relative like every DSH app route. */
    const API_ROUTE = 'api/memory'

    /** Must match the Host half's prompt budget; only used for the advisory footer. */
    const PROMPT_BUDGET_CHARS = 12000

    /** Must match the Host half's per-memory limit. */
    const MAX_CONTENT_LENGTH = 8000

    /** English copy; one of the two baseline locales the locale service requires. */
    const en = {
      nav: 'Memory',
      title: 'User memory',
      hint: 'Durable preferences that apply to every conversation. Enabled memories are added to the system prompt of every session automatically — they are sent to the model, so do not store secrets. The agent can also save memories when you ask it to remember something.',
      add: 'Add memory',
      refresh: 'Refresh',
      save: 'Save',
      saving: 'Saving…',
      cancel: 'Cancel',
      edit: 'Edit',
      delete: 'Delete',
      confirmDelete: 'Delete this memory?',
      confirm: 'Delete',
      loading: 'Loading memories…',
      loadFailed: 'Could not load memories.',
      retry: 'Retry',
      saveFailed: 'Could not save the change.',
      titleLabel: 'Title (optional)',
      titlePlaceholder: 'A short name for this memory',
      contentLabel: 'Memory content',
      contentPlaceholder: 'What should the agent always know or do?',
      contentRequired: 'Write what should be remembered.',
      untitled: 'Untitled memory',
      disabled: 'Paused',
      toggleOn: 'Pause this memory',
      toggleOff: 'Enable this memory',
      pathLabel: 'Stored in',
      warningCorrupt: 'Stored memories could not be read; the previous file was kept at {path}.',
      warningCorruptUnbacked: 'Stored memories could not be read, and the previous file could not be backed up.',
      warningOversize: 'A saved memory is longer than the current limit; it is shortened in the prompt until you edit it.',
      warningDropped: '{count} saved record(s) could not be used; a copy of the file is kept at {path}.',
      warningDroppedNoBackup: '{count} saved record(s) could not be used, and the file could not be backed up.',
      warningUnreadable: 'The memory file cannot be read. Check its permissions or close the program using it, then refresh.',
      budgetWarning: 'Enabled memories are long; the part beyond the prompt budget is shortened or left out.',
      empty: 'No memories yet. Add one for something the agent should always know, for example: “Downloads from Hugging Face go through the local proxy 127.0.0.1:7897.”',
      newEntryTitle: 'New memory',
      editEntryTitle: 'Edit memory',
      appliesHint: 'Changes apply from your next message and are included in every new session.',
    }

    /** Chinese copy. */
    const zh = {
      nav: '记忆',
      title: '用户记忆',
      hint: '适用于所有会话的长期偏好。启用的记忆会自动加入每个会话的系统提示词；它们会作为提示词发送给模型，请勿写入密钥等机密信息。你让智能体“记住”某事时，它也能直接保存到这里。',
      add: '新增记忆',
      refresh: '刷新',
      save: '保存',
      saving: '保存中…',
      cancel: '取消',
      edit: '编辑',
      delete: '删除',
      confirmDelete: '确认删除这条记忆？',
      confirm: '确认删除',
      loading: '正在加载记忆…',
      loadFailed: '无法加载记忆。',
      retry: '重试',
      saveFailed: '保存失败。',
      titleLabel: '标题（可选）',
      titlePlaceholder: '给这条记忆起个短名字',
      contentLabel: '记忆内容',
      contentPlaceholder: '希望智能体始终知道或遵守什么？',
      contentRequired: '请填写要记住的内容。',
      untitled: '未命名记忆',
      disabled: '已暂停',
      toggleOn: '暂停这条记忆',
      toggleOff: '启用这条记忆',
      pathLabel: '保存位置',
      warningCorrupt: '无法读取已保存的记忆；原文件已备份到 {path}。',
      warningCorruptUnbacked: '无法读取已保存的记忆，且原文件未能备份。',
      warningOversize: '有记忆超过当前长度上限，在提示词中会被缩短；请编辑缩短它。',
      warningDropped: '有 {count} 条记录无法使用；原文件副本已保存到 {path}。',
      warningDroppedNoBackup: '有 {count} 条记录无法使用，且未能备份原文件。',
      warningUnreadable: '记忆文件无法读取。请检查文件权限，或关闭占用它的程序后点刷新重试。',
      budgetWarning: '启用的记忆合计较长，超出提示词预算的部分会被缩短或省略。',
      empty: '还没有记忆。可以把希望智能体一直知道的事写成一条，例如：“从 Hugging Face 下载权重时走本地代理 127.0.0.1:7897”。',
      newEntryTitle: '新增记忆',
      editEntryTitle: '编辑记忆',
      appliesHint: '修改从下一条消息开始生效，并会加入每个新会话。',
    }

    /** Page styles; every color is a host theme token so light and dark both follow the app. */
    const STYLES = `
.dsh-memory-page{display:flex;flex-direction:column;gap:14px;padding:2px 0 24px;color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.55}
.dsh-memory-header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dsh-memory-title{margin:0 0 4px;font-size:18px;font-weight:600;line-height:1.4}
.dsh-memory-hint{margin:0;font-size:13px;color:var(--dsw-alias-label-secondary);max-width:520px}
.dsh-memory-toolbar{display:flex;align-items:center;gap:8px;flex-shrink:0}
.dsh-memory-button{box-sizing:border-box;font:inherit;font-size:13px;height:32px;padding:0 12px;border-radius:var(--dsw-radius-sm,8px);border:1px solid var(--dsw-alias-border-l4,var(--dsw-alias-border-l2));background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;white-space:nowrap;transition:background-color .15s ease,border-color .15s ease,color .15s ease}
.dsh-memory-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-memory-button:disabled{opacity:.5;cursor:default}
.dsh-memory-primary{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary));color:var(--dsw-alias-label-primary-foreground,#fff);border-color:transparent}
.dsh-memory-small{height:28px;padding:0 9px;font-size:12px}
.dsh-memory-danger{color:var(--dsw-alias-state-error-primary)}
.dsh-memory-danger-solid{background:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary-foreground,#fff);border-color:transparent}
@media (hover:hover){
.dsh-memory-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-1))}
.dsh-memory-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary)))}
.dsh-memory-danger-solid:hover:not(:disabled){background:var(--dsw-alias-state-error-primary)}
}
.dsh-memory-card{border:1px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l2));border-radius:var(--dsw-radius-md,12px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-2))}
.dsh-memory-editor{display:flex;flex-direction:column;gap:10px;padding:14px}
.dsh-memory-editor-title{margin:0;font-size:14px;font-weight:600}
.dsh-memory-field{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--dsw-alias-label-secondary)}
.dsh-memory-input,.dsh-memory-textarea{box-sizing:border-box;width:100%;font:inherit;font-size:13px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l4,var(--dsw-alias-border-l2));border-radius:var(--dsw-radius-sm,8px);padding:7px 10px}
.dsh-memory-input:focus,.dsh-memory-textarea:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}
.dsh-memory-textarea{min-height:96px;resize:vertical;line-height:1.5}
.dsh-memory-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}
.dsh-memory-list{display:flex;flex-direction:column;gap:8px}
.dsh-memory-entry{display:flex;flex-direction:column;gap:6px;padding:12px 14px}
.dsh-memory-entry[data-enabled="false"]{opacity:.72}
.dsh-memory-entry-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.dsh-memory-entry-heading{display:flex;align-items:center;gap:8px;min-width:0}
.dsh-memory-entry-title{font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-memory-entry-actions{display:flex;align-items:center;gap:6px;flex-shrink:0;flex-wrap:wrap}
.dsh-memory-entry-content{margin:0;font-size:13px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere}
.dsh-memory-confirm-text{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsh-memory-badge{font-size:11px;padding:1px 7px;border-radius:999px;border:1px solid var(--dsw-alias-border-l4,var(--dsw-alias-border-l2));color:var(--dsw-alias-label-secondary)}
.dsh-memory-switch{position:relative;width:32px;height:18px;padding:0;border:none;border-radius:999px;background:var(--dsw-alias-border-l4,var(--dsw-alias-border-l2));cursor:pointer;flex-shrink:0;transition:background-color .15s ease}
.dsh-memory-switch[data-on="true"]{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary))}
.dsh-memory-switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-memory-switch:disabled{opacity:.5;cursor:default}
.dsh-memory-switch-knob{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-switch-thumb,#fff);transition:transform .15s ease}
.dsh-memory-switch[data-on="true"] .dsh-memory-switch-knob{transform:translateX(14px)}
.dsh-memory-error{margin:0;font-size:13px;color:var(--dsw-alias-state-error-primary)}
.dsh-memory-warning{margin:0;font-size:13px;color:var(--dsw-alias-state-warn-label,var(--dsw-alias-state-warn-primary))}
.dsh-memory-muted{margin:0;font-size:13px;color:var(--dsw-alias-label-secondary)}
.dsh-memory-empty{margin:0;padding:18px 16px;border:1px dashed var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,12px);text-align:center;font-size:13px;color:var(--dsw-alias-label-secondary)}
.dsh-memory-foot{margin:2px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
`

    /**
     * Call the Host's memory route.
     * @param body - mutation payload; omitted for a read.
     * @returns the Host snapshot.
     */
    async function callApi(body) {
      const response = await fetch(API_ROUTE, body === undefined
        ? { method: 'GET', headers: { accept: 'application/json' } }
        : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      let data
      try {
        data = await response.json()
      } catch {
        data = undefined
      }
      if (!response.ok) {
        const reason = data && typeof data.error === 'string' ? data.error : `HTTP ${response.status}`
        throw new Error(reason)
      }
      if (data === undefined || !Array.isArray(data.entries)) throw new Error('Unexpected response from the Host')
      return data
    }

    /**
     * Navigation glyph for the Memory settings section.
     * @param props - shell-provided `size` and `active`.
     */
    function MemoryIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 16
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 36 36',
        fill: 'none',
        'aria-hidden': true,
      },
      h('rect', { x: 6.5, y: 6, width: 19, height: 19, rx: 5, fill: 'url(#dsh-memory-icon-back)', opacity: 0.55 }),
      h('rect', { x: 10.5, y: 10.5, width: 19, height: 19, rx: 5, fill: 'url(#dsh-memory-icon-front)' }),
      h('path', {
        d: 'M14.5 16.2H25.5M14.5 20H25.5M14.5 23.8H21.5',
        stroke: '#FFFFFF',
        strokeWidth: 2,
        strokeLinecap: 'round',
      }),
      h('defs', null,
        h('linearGradient', {
          id: 'dsh-memory-icon-front',
          x1: 20, y1: 10.5, x2: 20, y2: 29.5, gradientUnits: 'userSpaceOnUse',
        },
        h('stop', { offset: 0, stopColor: '#69B9FF' }),
        h('stop', { offset: 1, stopColor: '#324DE2' })),
        h('linearGradient', {
          id: 'dsh-memory-icon-back',
          x1: 16, y1: 6, x2: 16, y2: 25, gradientUnits: 'userSpaceOnUse',
        },
        h('stop', { offset: 0, stopColor: '#7CB7FF' }),
        h('stop', { offset: 1, stopColor: '#4A65E8' }))))
    }

    /**
     * One editable memory row.
     * @param props - entry, locale binder, busy/confirm flags, and row actions.
     */
    function MemoryEntry(props) {
      const { entry, t, busy, confirming } = props
      const actions = confirming
        ? [
          h('span', { key: 'confirm-text', className: 'dsh-memory-confirm-text' }, t('confirmDelete')),
          h('button', {
            key: 'confirm',
            type: 'button',
            className: 'dsh-memory-button dsh-memory-small dsh-memory-danger-solid',
            disabled: busy,
            onClick: () => { props.onDelete(entry) },
          }, t('confirm')),
          h('button', {
            key: 'cancel',
            type: 'button',
            className: 'dsh-memory-button dsh-memory-small',
            disabled: busy,
            onClick: () => { props.onCancelDelete() },
          }, t('cancel')),
        ]
        : [
          h('button', {
            key: 'toggle',
            type: 'button',
            role: 'switch',
            'aria-checked': entry.enabled,
            'aria-label': entry.enabled ? t('toggleOn') : t('toggleOff'),
            title: entry.enabled ? t('toggleOn') : t('toggleOff'),
            className: 'dsh-memory-switch',
            'data-on': entry.enabled ? 'true' : 'false',
            disabled: busy,
            onClick: () => { props.onToggle(entry) },
          }, h('span', { className: 'dsh-memory-switch-knob' })),
          h('button', {
            key: 'edit',
            type: 'button',
            className: 'dsh-memory-button dsh-memory-small',
            disabled: busy,
            onClick: () => { props.onEdit(entry) },
          }, t('edit')),
          h('button', {
            key: 'delete',
            type: 'button',
            className: 'dsh-memory-button dsh-memory-small dsh-memory-danger',
            disabled: busy,
            onClick: () => { props.onAskDelete(entry) },
          }, t('delete')),
        ]
      return h('article', { className: 'dsh-memory-entry dsh-memory-card', 'data-enabled': entry.enabled ? 'true' : 'false' },
        h('div', { className: 'dsh-memory-entry-head' },
          h('div', { className: 'dsh-memory-entry-heading' },
            h('span', { className: 'dsh-memory-entry-title' }, entry.title || t('untitled')),
            entry.enabled ? null : h('span', { className: 'dsh-memory-badge' }, t('disabled'))),
          h('div', { className: 'dsh-memory-entry-actions' }, actions)),
        h('p', { className: 'dsh-memory-entry-content' }, entry.content))
    }

    /**
     * The Settings page: one list plus an inline editor.
     * @param props - locale seat and the shell's close callback.
     */
    function MemoryPage(props) {
      const t = props.t
      const [snapshot, setSnapshot] = useState({ entries: [], file: '', warning: null })
      const [status, setStatus] = useState('loading')
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const [draft, setDraft] = useState(null)
      const [confirmingId, setConfirmingId] = useState(undefined)
      const alive = useRef(true)
      // The renderer may hand a fresh `t` on each render; keep the latest one
      // available to stable callbacks so effects cannot restart in a loop.
      const translate = useRef(t)
      translate.current = t

      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      const refresh = useCallback(async () => {
        setStatus('loading')
        setError('')
        try {
          const data = await callApi()
          if (!alive.current) return
          setSnapshot(data)
          setStatus('ready')
        } catch (cause) {
          if (!alive.current) return
          setError(`${translate.current('loadFailed')} ${cause instanceof Error ? cause.message : String(cause)}`)
          setStatus('error')
        }
      }, [])

      useEffect(() => { void refresh() }, [refresh])

      const mutate = useCallback(async (body) => {
        setBusy(true)
        setError('')
        try {
          const data = await callApi(body)
          if (alive.current) {
            setSnapshot(data)
            setStatus('ready')
            setConfirmingId(undefined)
          }
          return true
        } catch (cause) {
          if (alive.current) {
            setError(`${translate.current('saveFailed')} ${cause instanceof Error ? cause.message : String(cause)}`)
          }
          return false
        } finally {
          if (alive.current) setBusy(false)
        }
      }, [])

      const startCreate = () => { setDraft({ id: '', title: '', content: '' }); setError('') }
      const startEdit = (entry) => { setDraft({ id: entry.id, title: entry.title, content: entry.content }); setError('') }
      const cancelDraft = () => { setDraft(null); setError('') }

      const submitDraft = async (event) => {
        event.preventDefault()
        if (draft === null || busy) return
        const content = draft.content.trim()
        if (content.length === 0) {
          setError(t('contentRequired'))
          return
        }
        const saved = await mutate({
          action: 'save',
          ...(draft.id === '' ? {} : { id: draft.id }),
          title: draft.title,
          content,
        })
        if (saved) setDraft(null)
      }

      const deleteEntry = async (entry) => {
        await mutate({ action: 'delete', id: entry.id })
      }

      const toggleEntry = async (entry) => {
        await mutate({ action: 'setEnabled', id: entry.id, enabled: !entry.enabled })
      }

      const editor = draft === null ? null : h('form', { className: 'dsh-memory-editor dsh-memory-card', onSubmit: submitDraft },
        h('h3', { className: 'dsh-memory-editor-title' }, draft.id === '' ? t('newEntryTitle') : t('editEntryTitle')),
        h('label', { className: 'dsh-memory-field' },
          h('span', null, t('titleLabel')),
          h('input', {
            className: 'dsh-memory-input',
            type: 'text',
            value: draft.title,
            maxLength: 200,
            placeholder: t('titlePlaceholder'),
            disabled: busy,
            onChange: (event) => { setDraft({ ...draft, title: event.target.value }) },
          })),
        h('label', { className: 'dsh-memory-field' },
          h('span', null, t('contentLabel')),
          h('textarea', {
            className: 'dsh-memory-textarea',
            value: draft.content,
            rows: 4,
            maxLength: MAX_CONTENT_LENGTH,
            autoFocus: true,
            placeholder: t('contentPlaceholder'),
            disabled: busy,
            onChange: (event) => { setDraft({ ...draft, content: event.target.value }) },
          })),
        error === '' ? null : h('p', { className: 'dsh-memory-error', role: 'alert' }, error),
        h('div', { className: 'dsh-memory-actions' },
          h('button', {
            type: 'button',
            className: 'dsh-memory-button',
            disabled: busy,
            onClick: cancelDraft,
          }, t('cancel')),
          h('button', {
            type: 'submit',
            className: 'dsh-memory-button dsh-memory-primary',
            disabled: busy,
          }, busy ? t('saving') : t('save'))))

      const list = snapshot.entries.map(entry => h(MemoryEntry, {
        key: entry.id,
        entry,
        t,
        busy,
        confirming: confirmingId === entry.id,
        onEdit: startEdit,
        onAskDelete: (target) => { setConfirmingId(target.id); setError('') },
        onCancelDelete: () => { setConfirmingId(undefined) },
        onDelete: (target) => { void deleteEntry(target) },
        onToggle: (target) => { void toggleEntry(target) },
      }))

      const enabledChars = snapshot.entries.reduce((total, entry) =>
        entry.enabled ? total + entry.content.length + entry.title.length + 2 : total, 0)

      const warning = snapshot.warning
      let warningText = ''
      if (warning !== null && warning !== undefined) {
        if (warning.code === 'corrupt' && typeof warning.path === 'string') {
          warningText = t('warningCorrupt', { path: warning.path })
        } else if (warning.code === 'corrupt-unbacked') {
          warningText = t('warningCorruptUnbacked')
        } else if (warning.code === 'oversize') {
          warningText = t('warningOversize')
        } else if (warning.code === 'dropped') {
          const count = String(typeof warning.count === 'number' ? warning.count : 0)
          warningText = typeof warning.path === 'string' && warning.path !== ''
            ? t('warningDropped', { count, path: warning.path })
            : t('warningDroppedNoBackup', { count })
        } else if (warning.code === 'unreadable') {
          warningText = t('warningUnreadable')
            + (typeof warning.message === 'string' && warning.message !== '' ? ` (${warning.message})` : '')
        }
      }

      return h('div', { className: 'dsh-memory-page' },
        h('style', null, STYLES),
        h('header', { className: 'dsh-memory-header' },
          h('div', null,
            h('h2', { className: 'dsh-memory-title' }, t('title')),
            h('p', { className: 'dsh-memory-hint' }, t('hint'))),
          h('div', { className: 'dsh-memory-toolbar' },
            h('button', {
              type: 'button',
              className: 'dsh-memory-button',
              disabled: busy || status === 'loading',
              onClick: () => { void refresh() },
            }, t('refresh')),
            draft === null
              ? h('button', {
                type: 'button',
                className: 'dsh-memory-button dsh-memory-primary',
                disabled: busy,
                onClick: startCreate,
              }, t('add'))
              : null)),
        warningText === '' ? null : h('p', { className: 'dsh-memory-warning' }, warningText),
        enabledChars > PROMPT_BUDGET_CHARS ? h('p', { className: 'dsh-memory-warning' }, t('budgetWarning')) : null,
        editor,
        draft === null && error !== ''
          ? h('p', { className: 'dsh-memory-error', role: 'alert' }, `${error} `,
            status === 'error' ? h('button', {
              type: 'button',
              className: 'dsh-memory-button dsh-memory-small',
              onClick: () => { void refresh() },
            }, t('retry')) : null)
          : null,
        status === 'loading' && snapshot.entries.length === 0
          ? h('p', { className: 'dsh-memory-muted' }, t('loading'))
          : null,
        status === 'ready' && snapshot.entries.length === 0 && warningText === ''
          ? h('p', { className: 'dsh-memory-empty' }, t('empty'))
          : null,
        snapshot.entries.length === 0 ? null : h('div', { className: 'dsh-memory-list' }, list),
        h('p', { className: 'dsh-memory-foot' },
          t('appliesHint'),
          snapshot.file === '' ? null : h('br'),
          snapshot.file === '' ? null : `${t('pathLabel')}: ${snapshot.file}`))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-memory: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'memory',
          order: 18,
          label: () => t('nav'),
          locale: NS,
        }, MemoryPage))
        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'memory',
          order: 18,
        }, MemoryIcon))
      },
    }
  },
})
