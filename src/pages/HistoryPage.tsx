import { Component, lazy, Suspense, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'

/** 捕获子树渲染异常，防止整页白屏 */
class DetailErrorBoundary extends Component<
  { children: ReactNode },
  { error: string | null }
> {
  constructor(props: { children: ReactNode }) {
    super(props)
    this.state = { error: null }
  }
  static getDerivedStateFromError(err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="mt-4 rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-3">
          <p className="text-sm font-medium text-rose-300">渲染出错</p>
          <p className="mt-1 text-xs text-rose-400/80 break-all">{this.state.error}</p>
        </div>
      )
    }
    return this.props.children
  }
}
import {
  AI_READING_SERIF,
  READING_PANEL_SURFACE_STYLE,
  AiReportMarkdown,
  aiMarkdownComponents,
  normalizeAiReportMarkdown,
} from '../lib/aiReportMarkdown'
import { TOPIC_TABS, parseAiReportTopics, type TopicTabKey } from '../lib/aiReportTopics'
import { resolveMiniProgramArchiveDestination } from '../lib/miniProgramEntry'
import {
  canUpgradeToDeepReading,
  parseReadingReportVersions,
  type AiReadingMode,
} from '../lib/readingReportVersions'
import {
  deleteReading,
  generateBindingCode,
  getReading,
  getReadingForMiniprogram,
  getReadings,
  getReadingsForMiniprogram,
  isHeBanInputData,
  saveReading,
  setPrimaryReading,
  updateReadingCalendar,
  updateReadingName,
  type BaziSummary,
  type ReadingDetail,
  type ReadingListItem,
} from '../lib/history'
import { buildReadingPrompt, fetchAIReading } from '../lib/ai'
import { usePoints } from '../lib/PointsContext'
import { POINTS_COST } from '../lib/points'
import PointsModal from '../components/PointsModal'
import { saveDailyTipProfile } from '../lib/dailyTipProfile'
import type { HeBanResults, HeBanUserInput, ReportResults, UserInput } from '../lib/types'

const Step2ChartsSection = lazy(() =>
  import('./Step2Results').then((module) => ({ default: module.Step2ChartsSection })),
)

/** 从 input_data 里提取用于展示的出生日期字符串（阳历/阴历均兼容） */
function getBirthLabel(row: ReadingListItem): string {
  const data = row.input_data
  if (!data) return row.birth_date ?? '—'
  try {
    const input = isHeBanInputData(data) ? data.personA : (data as UserInput)
    const { year, month, day, hour, minute = 0 } = input.birth
    const calType = input.calendarType === '农历' ? '农' : '阳'
    return `${calType}历 ${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  } catch {
    return row.birth_date ?? '—'
  }
}

function HistoryTopicTabs({ markdown }: { markdown: string }) {
  const [activeTab, setActiveTab] = useState<TopicTabKey>('greeting')
  const topics = useMemo(() => parseAiReportTopics(markdown), [markdown])
  const topicCount = TOPIC_TABS.slice(1).filter((tab) => topics[tab.key].trim()).length

  if (topicCount < 2) {
    return (
      <div
        className="prose prose-invert prose-sm ai-report-prose max-w-none leading-relaxed rounded-2xl border border-amber-900/35 p-5 shadow-[inset_0_1px_0_rgba(251,191,36,0.06)] sm:p-7"
        style={{ fontFamily: AI_READING_SERIF, ...READING_PANEL_SURFACE_STYLE }}
      >
        <AiReportMarkdown markdown={markdown} />
      </div>
    )
  }

  const currentIndex = TOPIC_TABS.findIndex((tab) => tab.key === activeTab)
  const prevTab = TOPIC_TABS[currentIndex - 1]
  const nextTab = TOPIC_TABS[currentIndex + 1]

  return (
    <div>
      <div className="mb-1 flex overflow-x-auto [-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex min-w-max gap-1.5 pb-2">
          {TOPIC_TABS.map((tab) => {
            const isActive = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={[
                  'flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition-all',
                  isActive
                    ? 'border-amber-400/70 bg-amber-400/20 text-amber-100 shadow-[inset_0_1px_0_rgba(251,191,36,0.15)]'
                    : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/20 hover:text-slate-200',
                ].join(' ')}
              >
                <span className="text-[13px] leading-none">{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div
        className="rounded-2xl border border-amber-900/35 p-5 shadow-[inset_0_1px_0_rgba(251,191,36,0.06)] sm:p-7"
        style={READING_PANEL_SURFACE_STYLE}
      >
        <div className="prose prose-invert prose-sm ai-report-prose max-w-none leading-relaxed" style={{ fontFamily: AI_READING_SERIF }}>
          <ReactMarkdown components={aiMarkdownComponents}>{topics[activeTab]}</ReactMarkdown>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        {prevTab ? (
          <button
            type="button"
            onClick={() => setActiveTab(prevTab.key)}
            className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-slate-300 hover:border-white/25 hover:text-slate-100"
          >
            <span>←</span>
            <span className="text-xs opacity-70">{prevTab.icon} {prevTab.label}</span>
          </button>
        ) : <span />}
        {nextTab ? (
          <button
            type="button"
            onClick={() => setActiveTab(nextTab.key)}
            className="flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-sm font-medium text-amber-100 hover:bg-amber-400/20"
          >
            <span className="text-xs opacity-70">{nextTab.icon} {nextTab.label}</span>
            <span>→</span>
          </button>
        ) : <span />}
      </div>
    </div>
  )
}

export interface HistoryPageProps {
  onBack: () => void
  /** 小程序访客没有任何个人档案时，直接进入新建测算流程 */
  onEmpty?: () => void
  /** 小程序访客模式：传入 supabase user_id，免登录查看该用户的历史记录（只读） */
  guestUid?: string
  /** 小程序访客模式：传入当前小程序展示的 readings.id，直接打开该详情 */
  initialSelectedId?: string
  /** 位于小程序 WebView 中，仅用于交互和跳转，不代表拥有写权限 */
  embeddedInMiniprogram?: boolean
  /** 从档案列表开始一次新测算 */
  onStartSingle?: () => void
  /** 从档案列表开始合盘测算 */
  onStartHeBan?: () => void
}

export default function HistoryPage({
  onBack,
  onEmpty,
  guestUid,
  initialSelectedId,
  embeddedInMiniprogram = false,
  onStartSingle,
  onStartHeBan,
}: HistoryPageProps) {
  /** 是否为小程序访客只读模式 */
  const isGuest = Boolean(guestUid)
  const isMiniProgramWebView = embeddedInMiniprogram
    || new URLSearchParams(window.location.search).get('miniprogram') === '1'
  const { balance, refresh: refreshPoints } = usePoints()
  const [list, setList] = useState<ReadingListItem[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState('')
  // 小程序直达时立即并行加载首条详情，不再等列表返回后才发起第二个请求。
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId || null)
  const [detail, setDetail] = useState<ReadingDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [reportMode, setReportMode] = useState<AiReadingMode>('quick')

  // 设为主档案相关状态
  const [primaryId, setPrimaryId] = useState<string | null>(() => {
    // 从列表里找出已标记的（初始为 null，等列表加载完再同步）
    return null
  })
  const [primaryLoading, setPrimaryLoading] = useState(false)

  // 绑定码相关状态
  const [bindingCode, setBindingCode] = useState<string | null>(null)
  const [bindingCodeExpiry, setBindingCodeExpiry] = useState<Date | null>(null)
  const [bindingCodeLoading, setBindingCodeLoading] = useState(false)
  const [showBindingPanel, setShowBindingPanel] = useState(false)
  const [bindingCodeSecondsLeft, setBindingCodeSecondsLeft] = useState(0)

  // 倒计时 effect
  useEffect(() => {
    if (!bindingCodeExpiry) { setBindingCodeSecondsLeft(0); return }
    const update = () => {
      const left = Math.max(0, Math.floor((bindingCodeExpiry.getTime() - Date.now()) / 1000))
      setBindingCodeSecondsLeft(left)
    }
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [bindingCodeExpiry])

  // 删除相关状态
  const [deletingId, setDeletingId] = useState<string | null>(null)   // 正在确认删除的 id
  const [deleteLoading, setDeleteLoading] = useState(false)

  // 修改名称相关状态
  const [editingName, setEditingName] = useState(false)
  const [nameInput, setNameInput] = useState('')
  const [nameLoading, setNameLoading] = useState(false)
  const [nameError, setNameError] = useState('')
  const [calendarSaving, setCalendarSaving] = useState(false)
  const [deepUpgradeLoading, setDeepUpgradeLoading] = useState(false)
  const [deepUpgradeError, setDeepUpgradeError] = useState('')
  const [showPointsModal, setShowPointsModal] = useState(false)

  // 单人排盘
  const [computedResults, setComputedResults] = useState<ReportResults | null>(null)
  const [computedLoading, setComputedLoading] = useState(false)
  const [computedError, setComputedError] = useState('')

  // 合盘排盘
  const [heBanResults, setHeBanResults] = useState<HeBanResults | null>(null)
  const [heBanLoading, setHeBanLoading] = useState(false)
  const [heBanError, setHeBanError] = useState('')

  // 判断当前详情是否为合盘
  const isHeBan = useMemo(() => isHeBanInputData(detail?.input_data ?? null), [detail?.input_data])

  useEffect(() => {
    if (embeddedInMiniprogram) return
    const id = 'mingli-font-noto-serif-sc'
    if (document.getElementById(id)) return
    const link = document.createElement('link')
    link.id = id
    link.rel = 'stylesheet'
    link.href =
      'https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@200;600;700&display=swap'
    document.head.appendChild(link)
  }, [embeddedInMiniprogram])

  useEffect(() => {
    // 小程序直达单条报告时，详情接口已并行开始；历史列表体积较大，不再阻塞报告首屏。
    if (embeddedInMiniprogram && initialSelectedId) {
      setLoading(false)
      return
    }
    let cancelled = false
    void (async () => {
      try {
        // 访客模式：通过 Vercel API 免登录查询；普通模式：走 Supabase Auth
        const rows = guestUid
          ? await getReadingsForMiniprogram(guestUid)
          : await getReadings()
        if (!cancelled) {
          setList(rows)
          if (
            embeddedInMiniprogram
            && resolveMiniProgramArchiveDestination(rows.length) === 'measurement'
            && onEmpty
          ) {
            onEmpty()
            return
          }
          const personalRows = rows.filter((row) => !isHeBanInputData(row.input_data ?? null))
          // 找出已标记的主档案
          const primary = (personalRows as (ReadingListItem & { is_primary?: boolean })[]).find(r => r.is_primary)
          if (primary) setPrimaryId(primary.id)
          if (embeddedInMiniprogram && initialSelectedId) {
            const target = rows.find(row => row.id === initialSelectedId) ?? primary ?? rows[0]
            if (target) {
              setSelectedId(target.id)
            } else {
              setListError('未找到可查看的历史测算记录')
            }
          }
        }
      } catch (e: unknown) {
        if (!cancelled) setListError(e instanceof Error ? e.message : '加载失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [embeddedInMiniprogram, guestUid, initialSelectedId, onEmpty])

  useEffect(() => {
    if (!selectedId) {
      setDetail(null)
      return
    }

    let cancelled = false
    setDetail(null)
    setDetailLoading(true)
    setDetailError('')
    void (async () => {
      try {
        const row = isGuest
          ? await getReadingForMiniprogram(guestUid ?? '', selectedId)
          : await getReading(selectedId)
        if (!cancelled) {
          setDetail(row)
          setNameInput(row.name ?? '')
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : JSON.stringify(e)
        console.error('[getReading] 详情加载失败:', e)
        if (!cancelled) setDetailError(msg || '加载失败，请刷新重试')
      } finally {
        if (!cancelled) setDetailLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedId, isGuest, guestUid])

  // 单人排盘计算
  useEffect(() => {
    if (!detail?.input_data || isHeBan) {
      setComputedResults(null)
      setComputedLoading(false)
      setComputedError('')
      return
    }
    let cancelled = false
    setComputedLoading(true)
    setComputedError('')
    setComputedResults(null)
    void (async () => {
      try {
        const { computeAll } = await import('../lib/mingli/computeReport')
        const res = computeAll(detail.input_data as UserInput)
        if (cancelled) return
        setComputedResults(res)
      } catch (e: unknown) {
        if (cancelled) return
        setComputedError(e instanceof Error ? e.message : '排盘失败')
      } finally {
        if (!cancelled) setComputedLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [detail?.input_data, isHeBan])

  // 合盘排盘计算
  useEffect(() => {
    if (!detail?.input_data || !isHeBan) {
      setHeBanResults(null)
      setHeBanLoading(false)
      setHeBanError('')
      return
    }
    let cancelled = false
    setHeBanLoading(true)
    setHeBanError('')
    setHeBanResults(null)
    void (async () => {
      try {
        const heBanInput = detail.input_data as HeBanUserInput
        const { computeAll } = await import('../lib/mingli/computeReport')
        const resultA = computeAll(heBanInput.personA)
        const resultB = computeAll(heBanInput.personB)
        if (cancelled) return
        setHeBanResults({ resultA, resultB })
      } catch (e: unknown) {
        if (cancelled) return
        setHeBanError(e instanceof Error ? e.message : '排盘失败')
      } finally {
        if (!cancelled) setHeBanLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [detail?.input_data, isHeBan])

  const reportVersions = useMemo(
    () => parseReadingReportVersions(detail?.ai_report),
    [detail?.ai_report],
  )

  const displayMd = useMemo(() => {
    const raw = reportVersions[reportMode] ?? reportVersions.deep ?? reportVersions.quick ?? ''
    return normalizeAiReportMarkdown(raw)
  }, [reportMode, reportVersions])

  // 历史页同时展示个人测算与合盘测算。
  const displayList = useMemo(
    () => list ?? [],
    [list],
  )

  // ── 设为主档案 ──
  const handleSetPrimary = async (id: string) => {
    setPrimaryLoading(true)
    try {
      // 找到这条记录的 input_data，计算 baziSummary
      const row = list?.find(r => r.id === id)
      let baziSummary: BaziSummary | undefined
      if (row?.input_data && !isHeBanInputData(row.input_data)) {
        try {
          const [{ calcBazi }, { computeAll }] = await Promise.all([
            import('../lib/mingli/bazi'),
            import('../lib/mingli/computeReport'),
          ])
          const bazi = calcBazi((row.input_data as UserInput).birth, (row.input_data as UserInput).calendarType ?? '公历')
          const fullResult = computeAll(row.input_data as UserInput)
          baziSummary = {
            pillars: bazi.pillars,
            elements: fullResult.bazi.elements.map(e => ({ element: e.element, percent: e.percent })),
          }
        } catch {
          // 计算失败不影响主流程
        }
      }
      await setPrimaryReading(id, baziSummary)
      setPrimaryId(id)
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : '操作失败')
    } finally {
      setPrimaryLoading(false)
    }
  }

  // ── 生成绑定码 ──
  const handleGenerateCode = async () => {
    setBindingCodeLoading(true)
    try {
      const code = await generateBindingCode()
      setBindingCode(code)
      setBindingCodeExpiry(new Date(Date.now() + 10 * 60 * 1000))
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : '生成失败')
    } finally {
      setBindingCodeLoading(false)
    }
  }

  // ── 删除处理 ──
  const handleDelete = async (id: string) => {
    setDeleteLoading(true)
    try {
      await deleteReading(id)
      setList((prev) => prev?.filter((r) => r.id !== id) ?? null)
      setDeletingId(null)
      // 若正在查看该详情，返回列表
      if (selectedId === id) {
        setSelectedId(null)
        setDetail(null)
      }
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : '删除失败')
    } finally {
      setDeleteLoading(false)
    }
  }

  // ── 修改名称处理 ──
  const handleSaveName = async () => {
    if (!selectedId || !nameInput.trim()) return
    setNameLoading(true)
    setNameError('')
    try {
      await updateReadingName(selectedId, nameInput.trim())
      setDetail((prev) => prev ? { ...prev, name: nameInput.trim() } : prev)
      setList((prev) =>
        prev?.map((r) => r.id === selectedId ? { ...r, name: nameInput.trim() } : r) ?? null,
      )
      setEditingName(false)
    } catch (e: unknown) {
      setNameError(e instanceof Error ? e.message : '修改失败')
    } finally {
      setNameLoading(false)
    }
  }

  const handleCalendarChange = async (calendarType: '公历' | '农历') => {
    if (!selectedId || !detail?.input_data || isHeBan) return
    const currentInput = detail.input_data as UserInput
    if ((currentInput.calendarType ?? '公历') === calendarType) return
    if (!window.confirm('切换日历会按新的日期体系重新计算档案，原 AI 解读将失效并可重新生成。继续吗？')) return

    setCalendarSaving(true)
    setNameError('')
    try {
      const nextInput: UserInput = { ...currentInput, calendarType }
      const [{ calcBazi }, { computeAll }] = await Promise.all([
        import('../lib/mingli/bazi'),
        import('../lib/mingli/computeReport'),
      ])
      const bazi = calcBazi(nextInput.birth, calendarType, nextInput)
      const result = computeAll(nextInput)
      const baziSummary: BaziSummary = {
        pillars: bazi.pillars,
        elements: result.bazi.elements.map((item) => ({ element: item.element, percent: item.percent })),
      }
      const birthDate = `${nextInput.birth.year}-${String(nextInput.birth.month).padStart(2, '0')}-${String(nextInput.birth.day).padStart(2, '0')}`

      await updateReadingCalendar(selectedId, nextInput, baziSummary)
      // 每日文化日课读取同一份资料；同步失败不应回滚已保存的档案。
      void saveDailyTipProfile(nextInput).catch((error) => console.warn('同步日课资料失败:', error))

      setDetail((prev) => prev ? {
        ...prev,
        input_data: nextInput,
        birth_date: birthDate,
        ai_report: null,
      } : prev)
      setList((prev) => prev?.map((row) => row.id === selectedId ? {
        ...row,
        input_data: nextInput,
        birth_date: birthDate,
        ai_report: null,
      } : row) ?? null)
    } catch (error: unknown) {
      setNameError(error instanceof Error ? error.message : '日历切换失败，请重试')
    } finally {
      setCalendarSaving(false)
    }
  }

  const handleDeepUpgrade = async () => {
    if (
      isGuest
      || !selectedId
      || !detail?.input_data
      || isHeBan
      || !computedResults
      || !canUpgradeToDeepReading(detail.ai_report)
    ) return

    if (balance < POINTS_COST.AI_READING_DEEP) {
      setShowPointsModal(true)
      return
    }

    setDeepUpgradeLoading(true)
    setDeepUpgradeError('')
    try {
      const input = detail.input_data as UserInput
      const prompt = buildReadingPrompt(input, computedResults, 'deep')
      const deepReport = await fetchAIReading(prompt, 'deep')
      const saved = await saveReading(input, deepReport, 'deep', selectedId)
      const mergedReport = typeof saved?.ai_report === 'string' ? saved.ai_report : null
      if (!mergedReport) throw new Error('深度解读已生成，但档案保存失败，请重试')

      setDetail((prev) => prev ? { ...prev, ai_report: mergedReport } : prev)
      setList((prev) => prev?.map((row) => (
        row.id === selectedId ? { ...row, ai_report: mergedReport } : row
      )) ?? null)
      setReportMode('deep')
    } catch (error: unknown) {
      setDeepUpgradeError(error instanceof Error ? error.message : '深度解读失败，请重试')
    } finally {
      setDeepUpgradeLoading(false)
      void refreshPoints()
    }
  }

  // ── 详情页 ──
  if (selectedId) {
    return (
      <div className="mx-auto max-w-xl px-4 pb-16 pt-8">
        {/* 顶部操作栏 */}
        <div className="mb-6 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedId(null)
              setDetail(null)
              setDetailError('')
              setEditingName(false)
            }}
            className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-slate-200 hover:border-white/20"
          >
            ← 返回列表
          </button>
          {detail && !detailLoading && !isGuest && (
            <button
              type="button"
              onClick={() => setDeletingId(selectedId)}
              className="rounded-xl border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-xs font-medium text-rose-300 hover:border-rose-400/50 hover:bg-rose-400/15"
            >
              删除记录
            </button>
          )}
        </div>

        {/* 加载中 / 错误状态 */}
        {detailLoading && <p className="mb-4 text-sm text-slate-400">加载中…</p>}
        {detailError && (
          <div className="mb-4 rounded-xl border border-rose-400/30 bg-rose-400/10 px-4 py-3">
            <p className="text-sm font-medium text-rose-300">加载失败</p>
            <p className="mt-1 text-xs text-rose-400/80 break-all">{detailError}</p>
          </div>
        )}

        {/* 标题 / 名称编辑区 */}
        {detail && !detailLoading ? (
          <div className="mb-5 rounded-2xl border border-amber-400/20 bg-white/[0.03] px-4 py-4">
            {editingName ? (
              <div className="flex items-center gap-2">
                <input
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void handleSaveName() }}
                  autoFocus
                  className="flex-1 rounded-xl border border-amber-400/40 bg-white/5 px-3 py-1.5 text-sm text-amber-100 outline-none focus:border-amber-400/70"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveName()}
                  disabled={nameLoading}
                  className="rounded-xl border border-amber-400/50 bg-amber-400/15 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-400/25 disabled:opacity-50"
                >
                  {nameLoading ? '保存…' : '保存'}
                </button>
                <button
                  type="button"
                  onClick={() => { setEditingName(false); setNameInput(detail.name ?? ''); setNameError('') }}
                  className="rounded-xl border border-white/10 px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200"
                >
                  取消
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-base font-semibold text-amber-100/95">{detail.name ?? '—'}</span>
                {selectedId === primaryId && !isHeBan && (
                  <span className="shrink-0 rounded-full bg-amber-400/20 px-2 py-0.5 text-xs font-medium text-amber-300">★ 我的五行</span>
                )}
                {isHeBan && (
                  <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-xs text-amber-300">合盘</span>
                )}
                {!isGuest && (
                  <button
                    type="button"
                    onClick={() => { setEditingName(true); setNameInput(detail.name ?? '') }}
                    className="ml-1 rounded-lg border border-white/10 px-2 py-0.5 text-[11px] text-slate-400 hover:border-white/20 hover:text-slate-200"
                  >
                    ✎ 修改名称
                  </button>
                )}
              </div>
            )}
            {nameError && <p className="mt-1 text-xs text-rose-400">{nameError}</p>}
            <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs text-slate-400">
              <span>{detail.birth_date ?? '—'}</span>
              <span>·</span>
              <span>{detail.created_at ? new Date(detail.created_at).toLocaleString() : '—'}</span>
            </div>
            {!isGuest && !isHeBan && detail.input_data ? (
              <div className="mt-4 border-t border-white/10 pt-3">
                <p className="mb-2 text-xs text-slate-400">出生日期按哪种日历填写</p>
                <div className="flex gap-2">
                  {(['公历', '农历'] as const).map((calendarType) => {
                    const active = (detail.input_data as UserInput).calendarType ?? '公历'
                    return (
                      <button
                        key={calendarType}
                        type="button"
                        disabled={calendarSaving || active === calendarType}
                        onClick={() => void handleCalendarChange(calendarType)}
                        className={`rounded-lg border px-3 py-1.5 text-xs transition ${
                          active === calendarType
                            ? 'border-amber-400/45 bg-amber-400/15 text-amber-100'
                            : 'border-white/10 bg-white/[0.04] text-slate-400 hover:border-amber-400/35 hover:text-amber-100'
                        } disabled:opacity-60`}
                      >
                        {calendarSaving && active !== calendarType ? '切换中…' : calendarType}
                      </button>
                    )
                  })}
                </div>
                <p className="mt-2 text-[11px] leading-5 text-slate-500">切换后会重新计算档案，原 AI 解读需要重新生成。</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* 单人排盘图表 */}
        {!isHeBan && (
          <>
            {computedLoading ? <p className="text-sm text-slate-400">加载排盘结果…</p> : null}
            {computedError ? <p className="text-sm text-rose-400">{computedError}</p> : null}
            {!computedLoading && !computedError && detail?.input_data && computedResults ? (
              <DetailErrorBoundary>
                <div className="space-y-5">
                  <Suspense fallback={<p className="text-sm text-slate-400">正在加载排盘图表…</p>}>
                    <Step2ChartsSection input={detail.input_data as UserInput} results={computedResults} />
                  </Suspense>
                </div>
              </DetailErrorBoundary>
            ) : null}
          </>
        )}

        {/* 合盘排盘图表 */}
        {isHeBan && detail?.input_data && (
          <>
            {heBanLoading ? <p className="text-sm text-slate-400">加载合盘排盘结果…</p> : null}
            {heBanError ? <p className="text-sm text-rose-400">{heBanError}</p> : null}
            {!heBanLoading && !heBanError && heBanResults ? (
              <div className="space-y-8">
                <div>
                  <h3 className="mb-3 text-sm font-semibold text-amber-100">
                    甲方 · {(detail.input_data as HeBanUserInput).personA.name}
                  </h3>
                  <Suspense fallback={<p className="text-sm text-slate-400">正在加载排盘图表…</p>}>
                    <Step2ChartsSection
                      input={(detail.input_data as HeBanUserInput).personA}
                      results={heBanResults.resultA}
                    />
                  </Suspense>
                </div>
                <div>
                  <h3 className="mb-3 text-sm font-semibold text-amber-100">
                    乙方 · {(detail.input_data as HeBanUserInput).personB.name}
                  </h3>
                  <Suspense fallback={<p className="text-sm text-slate-400">正在加载排盘图表…</p>}>
                    <Step2ChartsSection
                      input={(detail.input_data as HeBanUserInput).personB}
                      results={heBanResults.resultB}
                    />
                  </Suspense>
                </div>
              </div>
            ) : null}
          </>
        )}

        {/* AI 解读报告 */}
        {!detailLoading && !detailError && detail ? (
          <DetailErrorBoundary>
            <div className="mt-6 w-full">
              {reportVersions.quick && reportVersions.deep ? (
                <div className="mb-4 flex rounded-xl border border-white/10 bg-white/[0.04] p-1">
                  {(['quick', 'deep'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setReportMode(mode)}
                      className={`min-h-10 flex-1 rounded-lg px-3 py-2 text-sm font-medium transition ${
                        reportMode === mode
                          ? 'bg-amber-400/20 text-amber-100'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {mode === 'quick' ? '普通解读' : '深度解读'}
                    </button>
                  ))}
                </div>
              ) : null}
              <HistoryTopicTabs
                key={`${selectedId}-${reportMode}-${displayMd.length}`}
                markdown={displayMd}
              />
              {!isGuest && !isHeBan && canUpgradeToDeepReading(detail.ai_report) ? (
                <div className="mt-5 rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] p-5 text-center">
                  <p className="text-sm font-medium text-amber-100">继续查看更完整的主题分析</p>
                  <p className="mt-1 text-xs leading-5 text-slate-400">普通解读会保留，深度解读将增加情绪、人际、事业、身体养护与行动建议。</p>
                  <button
                    type="button"
                    onClick={() => void handleDeepUpgrade()}
                    disabled={deepUpgradeLoading || computedLoading || !computedResults}
                    className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full border border-amber-400/55 bg-amber-400/15 px-6 py-2.5 text-sm font-semibold text-amber-100 transition hover:bg-amber-400/25 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {deepUpgradeLoading
                      ? '正在生成深度解读…'
                      : `继续深度解读（${POINTS_COST.AI_READING_DEEP}积分）`}
                  </button>
                  {deepUpgradeError ? <p className="mt-3 text-xs text-rose-300">{deepUpgradeError}</p> : null}
                </div>
              ) : null}
            </div>
          </DetailErrorBoundary>
        ) : null}

        <PointsModal
          open={showPointsModal}
          onClose={() => setShowPointsModal(false)}
          defaultTab="buy"
        />

        {/* 删除确认弹窗 */}
        {deletingId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-6">
            <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-slate-900 p-6 shadow-2xl">
              <p className="mb-2 text-base font-semibold text-slate-100">确认删除？</p>
              <p className="mb-6 text-sm text-slate-400">删除后无法恢复，AI 解读内容也将一并删除。</p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setDeletingId(null)}
                  className="flex-1 rounded-xl border border-white/10 bg-white/5 py-2.5 text-sm text-slate-200 hover:border-white/20"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(deletingId)}
                  disabled={deleteLoading}
                  className="flex-1 rounded-xl border border-rose-400/40 bg-rose-400/15 py-2.5 text-sm font-medium text-rose-200 hover:bg-rose-400/25 disabled:opacity-50"
                >
                  {deleteLoading ? '删除中…' : '确认删除'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  // ── 列表页 ──

  return (
    <div className="mx-auto max-w-xl px-4 pb-16 pt-8">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-slate-200 hover:border-white/20"
      >
        ← 返回
      </button>
      <h2 className="mb-6 text-lg font-semibold tracking-wide text-amber-100">历史档案</h2>

      {!isGuest && (
        <div className="mb-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              if (onStartSingle) onStartSingle()
              else window.location.assign('/')
            }}
            className="rounded-xl border border-amber-400/35 bg-amber-400/10 px-3 py-2.5 text-sm font-medium text-amber-100 transition hover:bg-amber-400/20"
          >
            ✦ 新测算
          </button>
          <button
            type="button"
            onClick={() => {
              if (onStartHeBan) onStartHeBan()
              else window.location.assign('/?mode=heban')
            }}
            className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3 py-2.5 text-sm font-medium text-emerald-100 transition hover:bg-emerald-400/20"
          >
            ☯ 合盘测算
          </button>
        </div>
      )}

      {/* 绑定小程序入口（访客模式不显示） */}
      {!isGuest && !isMiniProgramWebView && <div className="mb-5">
        <button
          type="button"
          onClick={() => setShowBindingPanel(v => !v)}
          className="flex w-full items-center justify-between rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-3 text-left transition hover:border-amber-400/35 hover:bg-amber-400/8"
        >
          <div className="flex items-center gap-2">
            <span className="text-base">📱</span>
            <div>
              <div className="text-sm font-medium text-amber-100">迁移已有 H5 账号</div>
              <div className="text-xs text-slate-400 mt-0.5">
                仅老 H5 用户需要迁移；小程序新用户会自动开通并登录
              </div>
            </div>
          </div>
          <span className="text-slate-500 text-xs">{showBindingPanel ? '▲' : '▼'}</span>
        </button>

        {showBindingPanel && (
          <div className="mt-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-4">
            {bindingCode && bindingCodeExpiry ? (
              <div className="text-center">
                <p className="mb-1 text-xs text-slate-400">在松眠小程序「绑定账号」页面输入以下验证码</p>
                <div className="my-3 font-mono text-4xl font-bold tracking-[0.3em] text-amber-300">
                  {bindingCode}
                </div>
                <p className="text-xs text-slate-500">
                  {bindingCodeSecondsLeft > 0
                    ? `${Math.floor(bindingCodeSecondsLeft / 60).toString().padStart(2, '0')}:${(bindingCodeSecondsLeft % 60).toString().padStart(2, '0')} 后过期`
                    : '已过期，请重新生成'
                  }
                </p>
                <button
                  type="button"
                  onClick={() => void handleGenerateCode()}
                  disabled={bindingCodeLoading}
                  className="mt-3 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 disabled:opacity-50"
                >
                  重新生成
                </button>
              </div>
            ) : (
              <div className="text-center">
                <p className="mb-3 text-xs text-slate-400">点击生成一个 10 分钟有效的绑定码</p>
                <button
                  type="button"
                  onClick={() => void handleGenerateCode()}
                  disabled={bindingCodeLoading}
                  className="rounded-xl border border-amber-400/50 bg-amber-400/15 px-6 py-2.5 text-sm font-semibold text-amber-100 hover:bg-amber-400/25 disabled:opacity-50"
                >
                  {bindingCodeLoading ? '生成中…' : '生成绑定码'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>}

      {loading ? (
        <p className="text-sm text-slate-400">加载中…</p>
      ) : listError ? (
        <p className="text-sm text-rose-400">{listError}</p>
      ) : displayList.length === 0 ? (
        <p className="text-sm text-slate-400">暂无历史测算记录，去测算一次吧</p>
      ) : (
        <ul className="space-y-3">
          {displayList.map((row) => {
            const isPrimary = row.id === primaryId
            const rowIsHeBan = isHeBanInputData(row.input_data ?? null)
            const birthLabel = getBirthLabel(row)
            const updatedAt = row.created_at
              ? new Date(row.created_at).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
              : '—'
            return (
              <li key={row.id} className="space-y-1.5">
                {/* 主按钮 — 点击进入详情 */}
                <div className={`flex items-stretch gap-2 rounded-xl border transition-colors ${
                  isPrimary
                    ? 'border-amber-400/50 bg-amber-400/8'
                    : 'border-amber-400/20 bg-white/[0.04] hover:border-amber-400/40 hover:bg-white/[0.06]'
                }`}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(row.id)}
                    className="flex-1 px-4 py-3 text-left"
                  >
                    {/* 第一行：姓名 + 标签 + 时间 */}
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="font-medium text-amber-100/95 leading-snug truncate">{row.name ?? '未命名'}</span>
                        {isPrimary && (
                          <span className="shrink-0 rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 leading-none">
                            ★ 我的五行
                          </span>
                        )}
                        {rowIsHeBan && (
                          <span className="shrink-0 rounded-full bg-sky-400/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 leading-none">
                            合盘
                          </span>
                        )}
                        {row.has_ai_report === true || row.ai_report ? (
                          <span className="shrink-0 rounded-full bg-emerald-400/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 leading-none">
                            已解读
                          </span>
                        ) : row.has_ai_report === false ? (
                          <span className="shrink-0 rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-slate-500 leading-none">
                            未解读
                          </span>
                        ) : null}
                      </div>
                      <span className="shrink-0 text-[11px] text-slate-500">{updatedAt}</span>
                    </div>
                    {/* 第二行：出生日期 */}
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-xs text-slate-400 leading-relaxed">{birthLabel}</span>
                    </div>
                  </button>

                  {/* 右侧操作列（访客只读模式隐藏写操作） */}
                  {!isGuest && (
                    <div className="flex flex-col gap-1 py-2 pr-2">
                      {/* 仅个人档案可设为主档案 */}
                      {!rowIsHeBan && (
                        <button
                          type="button"
                          title={isPrimary ? '已是我的五行' : '设为我的五行'}
                          disabled={primaryLoading || isPrimary}
                          onClick={() => void handleSetPrimary(row.id)}
                          className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                            isPrimary
                              ? 'border-amber-400/30 bg-amber-400/10 text-amber-300 cursor-default'
                              : 'border-white/10 bg-white/[0.04] text-slate-400 hover:border-amber-400/40 hover:text-amber-200'
                          } disabled:opacity-60`}
                        >
                          {isPrimary ? '★' : '☆'}
                        </button>
                      )}
                      {/* 删除 */}
                      <button
                        type="button"
                        onClick={() => setDeletingId(row.id)}
                        title="删除"
                        className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-[11px] text-rose-400/70 transition hover:border-rose-400/30 hover:bg-rose-400/10 hover:text-rose-300"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {/* 删除确认弹窗 */}
      {deletingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-6">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-slate-900 p-6 shadow-2xl">
            <p className="mb-2 text-base font-semibold text-slate-100">确认删除？</p>
            <p className="mb-6 text-sm text-slate-400">删除后无法恢复，AI 解读内容也将一并删除。</p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setDeletingId(null)}
                className="flex-1 rounded-xl border border-white/10 bg-white/5 py-2.5 text-sm text-slate-200 hover:border-white/20"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(deletingId)}
                disabled={deleteLoading}
                className="flex-1 rounded-xl border border-rose-400/40 bg-rose-400/15 py-2.5 text-sm font-medium text-rose-200 hover:bg-rose-400/25 disabled:opacity-50"
              >
                {deleteLoading ? '删除中…' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
