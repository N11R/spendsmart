import { useState } from 'react'
import { setBudget } from '../api.js'
import { CATEGORIES } from '../constants.js'

// Form to set or change one category's monthly budget
function BudgetForm({ onSaved }) {
  const [category, setCategory] = useState('')
  const [amount, setAmount] = useState('')
  const [errors, setErrors] = useState([])
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setErrors([])

    if (!category) {
      setErrors(['Choose a category.'])
      return
    }

    setSaving(true)
    try {
      const { ok, data } = await setBudget(category, amount)
      if (ok) {
        setAmount('')
        onSaved(data.budgetStatus)
      } else {
        setErrors(data.errors || [data.error])
      }
    } catch {
      setErrors(['Could not reach the server. Make sure the API Gateway is running (npm start).'])
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="card">
      <h2>Set a Budget</h2>

      {/* noValidate: the Budget Service checks the amount and sends back the errors */}
      <form onSubmit={handleSubmit} noValidate>
        <div className="field-row">
          <label>
            Category
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">Choose a category</option>
              {CATEGORIES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Monthly budget ($)
            <input
              type="number"
              step="0.01"
              placeholder="200.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </label>
        </div>

        {errors.length > 0 && (
          <ul className="error-list" role="alert">
            {errors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        )}

        <button type="submit" disabled={saving}>
          {saving ? 'Saving...' : 'Save budget'}
        </button>
      </form>
    </section>
  )
}

export default BudgetForm