import { useState } from 'react'
import { Link } from 'react-router'
import { getInsights, ServiceUnavailableError } from '../api.js'
import ServiceNotice from '../components/ServiceNotice.jsx'

// Which of our services each AI tool calls (shown in "How this answer was produced")
const TOOL_INFO = {
  get_spending_by_category: { label: 'Checked spending by category', service: 'Expense Service' },
  get_budget_status: { label: 'Checked a budget', service: 'Budget Service' },
  get_recent_expenses: { label: 'Looked at recent expenses', service: 'Expense Service' },
  convert_currency: { label: 'Converted currency', service: 'Currency Service (Frankfurter API)' },
}

function describeArgs(args = {}) {
  const parts = Object.entries(args).map(([key, value]) => `${key}: ${value}`)
  return parts.length ? parts.join(', ') : 'no arguments'
}

function InsightsPage() {
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [unavailable, setUnavailable] = useState(false)

  async function handleGenerate() {
    setLoading(true)
    setError('')
    setUnavailable(false)
    try {
      setResult(await getInsights())
    } catch (err) {
      if (err instanceof ServiceUnavailableError) setUnavailable(true)
      else setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const warnings = result?.insights.filter((i) => i.type === 'warning') || []
  const tips = result?.insights.filter((i) => i.type === 'tip') || []

  return (
    <>
      <div className="page-heading">
        <h1 className="page-title">AI Insights</h1>
        <button type="button" onClick={handleGenerate} disabled={loading}>
          {loading ? 'Analyzing your spending...' : result ? 'Refresh insights' : 'Get my insights'}
        </button>
      </div>

      {/* The rest of the app keeps working when the AI service is down */}
      {unavailable && (
        <ServiceNotice service="The AI Agent Service">
          The rest of SpendSmart still works. Try again in a moment.
        </ServiceNotice>
      )}
      {error && (
        <p className="load-error" role="alert">
          {error}
        </p>
      )}

      {loading && (
        <section className="card" aria-busy="true">
          <p className="muted" role="status">
            The AI is looking at your expenses and budgets. This can take a few seconds.
          </p>
        </section>
      )}

      {!loading && !result && !error && !unavailable && (
        <section className="card insights-card">
          <h2>Insights and Alerts</h2>
          <p className="muted">
            Click <strong>Get my insights</strong>. The AI looks at your saved expenses and budgets, warns you about
            categories that are close to their limit, and suggests ways to save.
          </p>
        </section>
      )}

      {!loading && result && (
        <>
          <section className="card insights-card" aria-labelledby="summary-heading">
            <div className="label-row">
              <h2 id="summary-heading">Summary</h2>
              <span className="ai-tag">
                AI-generated{result.mode === 'mock' ? ' (mock mode)' : ''}
              </span>
            </div>
            <p>{result.summary}</p>
          </section>

          {result.insights.length === 0 ? (
            <section className="card">
              <p className="muted">No insights yet. Add some expenses and budgets, then try again.</p>
            </section>
          ) : (
            <div className="insight-columns">
              <InsightList title="Warnings" items={warnings} empty="No warnings. Your budgets look fine." />
              <InsightList title="Tips" items={tips} empty="No tips this time." />
            </div>
          )}

          <section className="card" aria-labelledby="trace-heading">
            <details className="tool-trace">
              <summary>
                <h2 id="trace-heading">How this answer was produced</h2>
              </summary>
              <p className="muted">
                The AI did not guess. It called these SpendSmart services through the API Gateway to read your real
                data, in this order:
              </p>
              {result.toolsUsed.length === 0 ? (
                <p className="muted">No tools were called.</p>
              ) : (
                <ol>
                  {result.toolsUsed.map((tool, index) => {
                    const toolName = tool.name || tool.tool
                    const info = TOOL_INFO[toolName] || { label: toolName, service: 'a SpendSmart service' }
                    return (
                      <li key={index}>
                        <strong>{info.label}</strong> <span className="muted">({info.service})</span>
                        <br />
                        <code>
                          {toolName}({describeArgs(tool.args)})
                        </code>
                      </li>
                    )
                  })}
                </ol>
              )}
            </details>
          </section>

          <p className="muted small">
            AI suggestions can be wrong. Check the numbers on the <Link to="/budgets">Budgets</Link> page before you
            make a decision.
          </p>
        </>
      )}
    </>
  )
}

// One column of insight cards. The category links to the Budgets page, where the real numbers are.
function InsightList({ title, items, empty }) {
  return (
    <section className="card" aria-label={title}>
      <h2>{title}</h2>
      {items.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className="insight-list">
          {items.map((item, index) => (
            <li key={index} className={`insight insight-${item.type}`}>
              <span className="insight-type">{item.type === 'warning' ? '⚠ Warning' : '💡 Tip'}</span>
              {item.category && (
                <Link to="/budgets" className="insight-category">
                  {item.category}
                </Link>
              )}
              <p>{item.message}</p>
              {item.expenseIds?.length > 0 && (
                <p className="muted small">
                  Based on{' '}
                  <Link to="/expenses">
                    {item.expenseIds.length === 1 ? 'expense' : 'expenses'} #{item.expenseIds.join(', #')}
                  </Link>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default InsightsPage