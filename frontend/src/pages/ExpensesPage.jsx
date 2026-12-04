import { useEffect, useState } from 'react'
import { getExpenses } from '../api.js'
import BudgetStatus from '../components/BudgetStatus.jsx'
import ExpenseForm from '../components/ExpenseForm.jsx'
import ExpenseList from '../components/ExpenseList.jsx'

function ExpensesPage() {
  const [expenses, setExpenses] = useState([])
  const [loadError, setLoadError] = useState('')
  // The server's latest response: { expense, budgetStatus }
  const [lastSaved, setLastSaved] = useState(null)

  useEffect(() => {
    getExpenses()
      .then(setExpenses)
      .catch(() => setLoadError('Could not load expenses. Make sure the API Gateway is running (npm start).'))
  }, [])

  function handleSaved(result) {
    setExpenses((current) => [...current, result.expense])
    setLastSaved(result)
    setLoadError('')
  }

  function handleUpdated(updated) {
    setExpenses((current) => current.map((expense) => (expense.id === updated.id ? updated : expense)))
  }

  function handleDeleted(id) {
    setExpenses((current) => current.filter((expense) => expense.id !== id))
  }

  return (
    <>
      <h1 className="page-title">Expenses</h1>
      <div className="top-row">
        <ExpenseForm onSaved={handleSaved} />
        <BudgetStatus result={lastSaved} />
      </div>
      <ExpenseList
        expenses={expenses}
        error={loadError}
        title="All Expenses"
        onUpdated={handleUpdated}
        onDeleted={handleDeleted}
      />
    </>
  )
}

export default ExpensesPage