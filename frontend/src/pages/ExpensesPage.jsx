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
  // Short confirmation after add, edit or delete
  const [message, setMessage] = useState('')

  useEffect(() => {
    getExpenses()
      .then(setExpenses)
      .catch(() => setLoadError('Could not load expenses. Make sure the API Gateway is running (npm start).'))
  }, [])

  function handleSaved(result) {
    setExpenses((current) => [...current, result.expense])
    setLastSaved(result)
    setLoadError('')
    setMessage(`Added ${result.expense.merchant}.`)
  }

  function handleUpdated(updated) {
    setExpenses((current) => current.map((expense) => (expense.id === updated.id ? updated : expense)))
    setMessage(`Saved your changes to ${updated.merchant}.`)
  }

  function handleDeleted(id) {
    const removed = expenses.find((expense) => expense.id === id)
    setExpenses((current) => current.filter((expense) => expense.id !== id))
    setMessage(removed ? `Deleted ${removed.merchant}.` : 'Expense deleted.')
  }

  return (
    <>
      <h1 className="page-title">Expenses</h1>
      {message && (
        <p className="success-note" role="status">
          {message}
        </p>
      )}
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