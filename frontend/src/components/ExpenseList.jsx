import { useState } from 'react'
import { deleteExpense, updateExpense } from '../api.js'
import { CATEGORIES, money } from '../constants.js'

// onUpdated and onDeleted are optional. When they are passed (Expenses page),
// each row gets Edit and Delete buttons. The Dashboard leaves them out.
function ExpenseList({ expenses, error, limit, title = 'Recent Expenses', onUpdated, onDeleted }) {
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(null)
  const [rowErrors, setRowErrors] = useState([])
  const [busy, setBusy] = useState(false)

  const canEdit = Boolean(onUpdated && onDeleted)

  // Newest first, by date
  const sorted = [...expenses].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
  const shown = limit ? sorted.slice(0, limit) : sorted

  function startEdit(expense) {
    setEditingId(expense.id)
    setForm({ merchant: expense.merchant, amount: expense.amount, category: expense.category, date: expense.date })
    setRowErrors([])
  }

  function cancelEdit() {
    setEditingId(null)
    setForm(null)
    setRowErrors([])
  }

  function handleChange(event) {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }

  async function saveEdit(id) {
    setBusy(true)
    setRowErrors([])
    try {
      const { ok, data } = await updateExpense(id, form)
      if (ok) {
        onUpdated(data.expense)
        cancelEdit()
      } else {
        // Same error format as adding: a list, or one message
        setRowErrors(data.errors || [data.error])
      }
    } catch {
      setRowErrors(['Could not reach the server. Make sure the API Gateway is running (npm start).'])
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(expense) {
    if (!window.confirm(`Delete ${expense.merchant} (${money(expense.amount)})?`)) return
    setBusy(true)
    try {
      await deleteExpense(expense.id)
      onDeleted(expense.id)
    } catch {
      window.alert('Could not delete this expense. Make sure the API Gateway is running (npm start).')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <h2>{title}</h2>

      {error && <p className="load-error">{error}</p>}
      {!error && expenses.length === 0 && <p className="muted">No expenses yet.</p>}

      {shown.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Merchant</th>
              <th>Category</th>
              <th className="amount">Amount</th>
              {canEdit && <th className="amount">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((expense) =>
              editingId === expense.id ? (
                <EditRow
                  key={expense.id}
                  form={form}
                  errors={rowErrors}
                  busy={busy}
                  onChange={handleChange}
                  onSave={() => saveEdit(expense.id)}
                  onCancel={cancelEdit}
                />
              ) : (
                <tr key={expense.id}>
                  <td>{expense.date}</td>
                  <td>{expense.merchant}</td>
                  <td>{expense.category}</td>
                  <td className="amount">{money(expense.amount)}</td>
                  {canEdit && (
                    <td className="actions">
                      <button type="button" className="secondary" onClick={() => startEdit(expense)} disabled={busy}>
                        Edit
                      </button>
                      <button type="button" className="danger" onClick={() => handleDelete(expense)} disabled={busy}>
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ),
            )}
          </tbody>
        </table>
      )}
    </section>
  )
}

// One row turned into inputs while it is being edited
function EditRow({ form, errors, busy, onChange, onSave, onCancel }) {
  return (
    <>
      <tr>
        <td>
          <input name="date" type="date" value={form.date} onChange={onChange} aria-label="Date" />
        </td>
        <td>
          <input name="merchant" type="text" value={form.merchant} onChange={onChange} aria-label="Merchant" />
        </td>
        <td>
          <select name="category" value={form.category} onChange={onChange} aria-label="Category">
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </td>
        <td className="amount">
          <input name="amount" type="number" step="0.01" value={form.amount} onChange={onChange} aria-label="Amount" />
        </td>
        <td className="actions">
          <button type="button" onClick={onSave} disabled={busy}>
            {busy ? 'Saving...' : 'Save'}
          </button>
          <button type="button" className="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        </td>
      </tr>
      {errors.length > 0 && (
        <tr className="row-errors">
          <td colSpan={5}>
            <ul className="error-list" role="alert">
              {errors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </>
  )
}

export default ExpenseList