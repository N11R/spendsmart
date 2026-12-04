import { useEffect, useState } from 'react'
import { getBudgets } from '../api.js'
import { CATEGORIES } from '../constants.js'
import BudgetBar from '../components/BudgetBar.jsx'
import BudgetForm from '../components/BudgetForm.jsx'
import ServiceNotice from '../components/ServiceNotice.jsx'

function BudgetsPage() {
  const [budgets, setBudgets] = useState(null)
  const [unavailable, setUnavailable] = useState(false)
  const [savedMessage, setSavedMessage] = useState('')

  useEffect(() => {
    getBudgets()
      .then(setBudgets)
      .catch(() => setUnavailable(true))
  }, [])

  // Put the saved budget in the list (replace it, or add it if it is new)
  function handleSaved(status) {
    setBudgets((current) => {
      const others = (current || []).filter((b) => b.category !== status.category)
      return [...others, status].sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category))
    })
    setUnavailable(false)
    setSavedMessage(`Saved: ${status.category} budget is now $${status.budget}.`)
  }

  return (
    <>
      <h1 className="page-title">Budgets</h1>
      <BudgetForm onSaved={handleSaved} />
      {savedMessage && <p className="muted">{savedMessage}</p>}
      <section className="card">
        <h2>Monthly Budgets by Category</h2>
        {unavailable && (
          <ServiceNotice service="The Budget Service">
            This page reads GET /api/budgets through the gateway.
          </ServiceNotice>
        )}
        {!unavailable && !budgets && <p className="muted">Loading budgets...</p>}
        {budgets && (
          <div className="budget-list">
            {budgets.map((status) => (
              <div key={status.category}>
                <BudgetBar status={status} />
                {status.warning && <p className="warning small">{status.warning}</p>}
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  )
}

export default BudgetsPage