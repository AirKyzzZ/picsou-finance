import '@testing-library/jest-dom/vitest'
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { SimulationSection } from './SimulationSection'
import type { GoalProgress, WealthPyramid } from '@/types/api'
import { AMOUNT_MASK, NEGATIVE_AMOUNT_CLASS } from '@/lib/money'
import { useAppStore } from '@/stores/app-store'
import { chooseSelectorOption, openSelector } from '@/test/astryx-selector'
import { escapeRegExp } from '@/test/escape-regexp'

const fact = (id: string) => document.querySelector(`[data-fact="${id}"]`)
/** A class or an account of the detail card, by its name. */
const row = (name: string) => screen.getByText(name).closest('li')!

const expenses = vi.hoisted(() => ({ value: 2000 as number | null }))
const plan = vi.hoisted(() => ({ monthly: 1000 }))
vi.mock('@/features/analysis/hooks', () => ({
  useProjection: () => ({
    data: { monthlyInflowEur: plan.monthly, scenarios: [{ key: 'REFERENCE', annualPercent: 0, riskyDelta: 0, points: [] }] },
  }),
  useAllocationTargets: () => ({ data: { monthlyEssentialExpenses: expenses.value } }),
}))

const netWorth = vi.hoisted(() => ({ value: 112000 }))
vi.mock('@/features/dashboard/hooks', () => ({
  useDashboard: () => ({ data: { totalNetWorth: netWorth.value } }),
}))

const goal = (overrides: Partial<GoalProgress>): GoalProgress => ({
  id: 1, name: 'Apport', type: 'SAVINGS_TARGET', createdAt: '2026-01-01T00:00:00Z', historyStartMonth: null,
  accounts: [{ id: 2, type: 'PEA', currentBalanceEur: 100000 } as GoalProgress['accounts'][number]],
  currentTotal: 100000, targetAmount: 120000, deadline: '2030-01-01', percentComplete: 83, monthlyNeeded: 500,
  avgMonthlyContribution: 1000, surplus: 500, monthsLeft: 37, isOnTrack: true, monthlyAmount: null,
  expectedReturn: null, startDate: null, endDate: null, allocations: [],
  ...overrides,
})
const goalsQuery = vi.hoisted(() => ({
  isError: false,
  refetch: (() => {}) as () => void,
  data: [] as GoalProgress[],
}))
vi.mock('@/features/goals/hooks', () => ({
  useGoals: () => (goalsQuery.isError
    ? { data: undefined, isError: true, refetch: goalsQuery.refetch }
    : { data: goalsQuery.data, isError: false, refetch: goalsQuery.refetch }),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts && typeof opts === 'object' ? `${key}:${Object.values(opts).join(',')}` : key,
    i18n: { resolvedLanguage: 'en', language: 'en' },
  }),
}))

const pyramid: WealthPyramid = {
  totalAssetsEur: 112000,
  allocatableEur: 100000,
  safetyNet: { valueEur: 10000, dailyCashEur: 2000, targetEur: null, coverage: null, excessEur: 0, known: false, score: null },
  tiers: [
    {
      tier: 'EQUITY', valueEur: 100000, actualPercent: 100, targetPercent: 50, targetEur: 0, gapPercent: 0,
      accounts: [{ accountId: 2, name: 'PEA', color: '#000', valueEur: 100000 }],
    },
  ],
  score: { global: null, allocation: null, misplacedPercent: 0, cryptoPenalty: 0, leverageBonus: 0, cryptoTopTenShare: null, loanToValue: null },
  alerts: [],
}

const scenarioPicker = () => screen.getByRole('combobox', { name: /analysis\.simulation\.title/ })
const choose = (preset: string) => chooseSelectorOption(scenarioPicker, new RegExp(`analysis\\.simulation\\.presets\\.${preset}`))
const shockField = (cls: string) =>
  screen.getByRole('textbox', { name: new RegExp(`custom\\.shock:analysis\\.simulation\\.shortClasses\\.${cls}`) })

describe('SimulationSection', () => {
  beforeEach(() => {
    expenses.value = 2000
    plan.monthly = 1000
    netWorth.value = 112000
    goalsQuery.isError = false
    goalsQuery.data = [goal({})]
    useAppStore.setState({ hideAmounts: false })
  })

  it('offers a retry instead of reporting no goals when the goals fail to load', () => {
    goalsQuery.isError = true
    goalsQuery.refetch = vi.fn()
    render(<SimulationSection pyramid={pyramid} />)

    expect(screen.getByText('analysis.error')).toBeInTheDocument()
    expect(fact('after')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(goalsQuery.refetch).toHaveBeenCalledOnce()
  })

  it('opens on the net worth the dashboard shows, and carries what a shock does not move over unchanged', () => {
    // The pyramid counts 112 000; the dashboard nets 10 000 of other debts out of it.
    netWorth.value = 102000
    render(<SimulationSection pyramid={pyramid} />)

    // 20 000 lost on the equities, out of the dashboard's 102 000, not the pyramid's 112 000.
    expect(screen.getByText(/^analysis\.simulation\.todayHelp:\D*102,000 /)).toBeInTheDocument()
    expect(fact('after')).toHaveTextContent(/82,000[-−]\D*20,000$/)
    const rest = row('analysis.simulation.rows.rest')
    // The same 10 000 owed before and after, with no change line, no colour and no bar: a debt is
    // neither a loss nor something owned.
    expect(within(rest).getByText(/10,000/)).toBeInTheDocument()
    expect(rest.querySelector(`.${NEGATIVE_AMOUNT_CLASS}`)).toBeNull()
    expect(within(rest).queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('leaves the rest out when the dashboard and the pyramid agree', () => {
    render(<SimulationSection pyramid={pyramid} />)

    expect(screen.queryByText('analysis.simulation.rows.rest')).not.toBeInTheDocument()
  })

  it('says how long the net worth takes to come back, and what that rests on', () => {
    render(<SimulationSection pyramid={pyramid} />)

    // 20 000 to rebuild at 1 000 a month and no return: a year and eight months. The duration is on
    // the card; what it rests on is behind its info icon.
    expect(fact('recovery')).toHaveTextContent(/^analysis\.simulation\.recoveryIn:.*duration\.years:1,analysis\.simulation\.duration\.months:8$/)
    expect(
      screen.getByText(
        /^analysis\.simulation\.todayHelp:\D*112,000 analysis\.simulation\.recovery\.savings:\D*1,000,0\.0%,analysis\.simulation\.duration\.both:analysis\.simulation\.duration\.years:1,analysis\.simulation\.duration\.months:8$/,
      ),
    ).toBeInTheDocument()
  })

  it('says the net worth would not come back when nothing is saved and nothing earned', () => {
    plan.monthly = 0
    render(<SimulationSection pyramid={pyramid} />)

    expect(fact('recovery')).toHaveTextContent('analysis.simulation.recoveryNever:50')
    expect(screen.getByText(/ analysis\.simulation\.recovery\.never:50$/)).toBeInTheDocument()
  })

  it('shows the equity crash by account, coloured as a loss on the change only', () => {
    render(<SimulationSection pyramid={pyramid} />)
    fireEvent.click(screen.getByRole('radio', { name: 'analysis.simulation.byAccount' }))

    const pea = row('PEA')
    // Today's level is the mark on its bar.
    expect(within(pea).getByLabelText(/^analysis\.simulation\.todayMark:\D*100,000$/)).toBeInTheDocument()
    expect(within(pea).getByText(/^\u20ac80,000$/)).not.toHaveClass(NEGATIVE_AMOUNT_CLASS)
    expect(within(pea).getByText(/20,000/)).toHaveClass(NEGATIVE_AMOUNT_CLASS)
  })

  it('lists only what the member holds, and marks only what the shock moves', () => {
    render(<SimulationSection pyramid={pyramid} />)

    // No crypto in this portfolio: "0 before, 0 after" says nothing.
    expect(screen.queryByText('analysis.simulation.classes.CRYPTO')).not.toBeInTheDocument()
    const cash = row('analysis.simulation.classes.CASH')
    expect(within(cash).getByRole('progressbar')).toBeInTheDocument()
    expect(within(cash).queryByLabelText(/todayMark/)).not.toBeInTheDocument()
  })

  it('shows no goals card to a member without a savings goal', () => {
    goalsQuery.data = []
    render(<SimulationSection pyramid={pyramid} />)

    expect(fact('after')).not.toBeNull()
    expect(screen.queryByRole('heading', { name: 'analysis.simulation.goals' })).not.toBeInTheDocument()
  })

  it('names the goal the crash pushes back, and by how long', () => {
    render(<SimulationSection pyramid={pyramid} />)

    const apport = screen.getByText('Apport').closest('li')!
    // 20 000 lost on the PEA, rebuilt at the goal's pace of 1 000 a month.
    expect(within(apport).getByText('analysis.simulation.slip:20')).toBeInTheDocument()
    expect(within(apport).getByText(/^analysis\.simulation\.goalStatus\.slipped:/)).toBeInTheDocument()
  })

  it('says a goal already reached is due again rather than "still expected this month"', () => {
    goalsQuery.data = [goal({ currentTotal: 100000, targetAmount: 90000 })]
    render(<SimulationSection pyramid={pyramid} />)

    const apport = screen.getByText('Apport').closest('li')!
    expect(within(apport).getByText(/^analysis\.simulation\.goalStatus\.reachedAgain:/)).toBeInTheDocument()
  })

  it('says so when the scenario leaves the net worth unchanged', () => {
    // No equity: the default equity crash moves nothing.
    netWorth.value = 12000
    render(<SimulationSection pyramid={{ ...pyramid, tiers: [] }} />)

    expect(fact('after')).toHaveTextContent(/^\D*12,000$/)
    expect(screen.getByText('analysis.simulation.unchanged')).toBeInTheDocument()
    expect(screen.queryByText(/analysis\.simulation\.recovery/)).not.toBeInTheDocument()
  })

  it('says what each preset does in the list, and once chosen when its name does not', async () => {
    render(<SimulationSection pyramid={pyramid} />)
    // "Stocks down 20%" is the whole shock already.
    expect(fact('shock')).toBeNull()

    const list = await openSelector(scenarioPicker)
    const crisis = within(list).getByRole('option', { name: /analysis\.simulation\.presets\.like2008/ })
    expect(crisis).toHaveTextContent(/shockPart\.EQUITY:[-\u2212]50%.*shockPart\.REAL_ESTATE:[-\u2212]15%.*shockPart\.CRYPTO:[-\u2212]70%/)
    fireEvent.click(crisis)

    expect(fact('shock')).toHaveTextContent(/^Analysis\.simulation\.shockPart\.EQUITY:[-\u2212]50%/)
  })

  it('asks for the expenses instead of showing a loss of income with no impact', async () => {
    expenses.value = null
    const configure = vi.fn()
    render(<SimulationSection pyramid={pyramid} onConfigureExpenses={configure} />)
    await choose('incomeLoss')

    expect(screen.getByText('analysis.simulation.expensesMissing')).toBeInTheDocument()
    expect(fact('after')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'analysis.simulation.configureExpenses' }))
    expect(configure).toHaveBeenCalledOnce()
  })

  it('counts the months without income in both views, last, so each reads down to the total', async () => {
    render(<SimulationSection pyramid={pyramid} />)
    await choose('incomeLoss')

    // The only row that moves: its amount is the loss, said once.
    expect(row('analysis.simulation.rows.incomeLoss').querySelectorAll(`.${NEGATIVE_AMOUNT_CLASS}`)).toHaveLength(1)
    expect(row('analysis.simulation.rows.incomeLoss').nextElementSibling).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'analysis.simulation.byAccount' }))
    expect(row('analysis.simulation.rows.incomeLoss').nextElementSibling).toBeNull()
  })

  it('treats an explicit custom expenses of zero as stated, not missing', async () => {
    render(<SimulationSection pyramid={pyramid} />)
    await choose('custom')
    fireEvent.change(screen.getByRole('textbox', { name: /custom\.incomeLossMonths/ }), { target: { value: '3' } })
    fireEvent.change(screen.getByRole('textbox', { name: /custom\.monthlyExpenses/ }), { target: { value: '0' } })

    expect(screen.queryByText('analysis.simulation.expensesMissing')).not.toBeInTheDocument()
    // Zero expenses, whatever was detected: the months without income cost nothing.
    expect(screen.getByText('analysis.simulation.unchanged')).toBeInTheDocument()
  })

  it('still asks for the expenses on a custom loss of income when the field is empty and none are detected', async () => {
    expenses.value = null
    render(<SimulationSection pyramid={pyramid} />)
    await choose('custom')
    fireEvent.change(screen.getByRole('textbox', { name: /custom\.incomeLossMonths/ }), { target: { value: '3' } })

    expect(screen.getByText('analysis.simulation.expensesMissing')).toBeInTheDocument()
  })

  it('runs a custom scenario, and says under the field what is wrong rather than showing half a result', async () => {
    render(<SimulationSection pyramid={pyramid} />)
    await choose('custom')
    expect(screen.getByText('analysis.simulation.appliedNone')).toBeInTheDocument()

    fireEvent.change(shockField('EQUITY'), { target: { value: '-50' } })
    expect(fact('after')).toHaveTextContent(/62,000/)
    // The form right below says it already.
    expect(fact('shock')).toBeNull()

    fireEvent.change(shockField('EQUITY'), { target: { value: '-150' } })
    expect(shockField('EQUITY')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText('analysis.simulation.custom.shockInvalid')).toBeInTheDocument()
    expect(screen.getByText('analysis.simulation.custom.invalid')).toBeInTheDocument()
    expect(fact('after')).toBeNull()
    expect(screen.queryByText('analysis.simulation.detailTitle')).not.toBeInTheDocument()
    // Only the field that is wrong says so.
    expect(shockField('CRYPTO')).not.toHaveAttribute('aria-invalid', 'true')
  })

  it('keeps a signed keypad for shocks and masks the detected amounts in privacy mode', async () => {
    useAppStore.setState({ hideAmounts: true })
    render(<SimulationSection pyramid={pyramid} />)
    await choose('custom')

    expect(shockField('EQUITY')).toHaveAttribute('inputmode', 'text')
    expect(screen.getByRole('textbox', { name: /custom\.incomeLossMonths/ })).toHaveAttribute('inputmode', 'numeric')
    // Both detected figures, the savings and the expenses, masked with their currency kept.
    const masked = escapeRegExp(AMOUNT_MASK)
    expect(screen.getAllByText(new RegExp(`^analysis\\.simulation\\.custom\\.keepHint:\\D*${masked}\\D*$`))).toHaveLength(2)
  })
})
