import React from 'react';
import { Plus, Trash2 } from 'lucide-react';

const MAX_FIXED_EXPENSES = 50;

export default function FixedExpensesEditor({ items = [], onChange }) {
  function update(index, field, value) {
    onChange(items.map((item, itemIndex) => (
      itemIndex === index ? { ...item, [field]: value } : item
    )));
  }

  function add() {
    if (items.length >= MAX_FIXED_EXPENSES) return;
    onChange([...items, {
      name: '', amount: '', category: '', dueDay: '1', dueMonth: '1',
      isEssential: true, recurrence: 'monthly', isActive: true,
    }]);
  }

  function remove(index) {
    onChange(items.filter((_, itemIndex) => itemIndex !== index));
  }

  return (
    <section className="fixed-expenses-editor">
      <header>
        <div>
          <h3>Planned fixed expenses</h3>
          <p>Plans are not paid transactions. Examples: hostel fees, mess charges, rent, transport passes, and subscriptions.</p>
        </div>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={add}
          disabled={items.length >= MAX_FIXED_EXPENSES}
        >
          <Plus size={15} /> Add expense
        </button>
      </header>

      {items.length === 0
        ? <p className="fixed-expenses-empty">No fixed expenses configured.</p>
        : (
          <div className="fixed-expense-list">
            {items.map((item, index) => (
              <div className="fixed-expense-row" key={item.id || `fixed-expense-${index}`}>
                <label>
                  Name
                  <input
                    type="text"
                    maxLength="80"
                    required
                    value={item.name}
                    onChange={(event) => update(index, 'name', event.target.value)}
                    placeholder="e.g. Hostel fees"
                  />
                </label>
                <label>
                  Monthly amount (₹)
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={item.amount}
                    onChange={(event) => update(index, 'amount', event.target.value)}
                  />
                </label>
                <label>
                  Category
                  <input
                    type="text"
                    maxLength="40"
                    required
                    value={item.category}
                    onChange={(event) => update(index, 'category', event.target.value)}
                    placeholder="e.g. housing"
                  />
                </label>
                <label>
                  Due day of month
                  <input
                    type="number"
                    min="1"
                    max="31"
                    step="1"
                    required
                    value={item.dueDay}
                    onChange={(event) => update(index, 'dueDay', event.target.value)}
                  />
                </label>
                <label>
                  Recurrence
                  <select
                    value={item.recurrence || 'monthly'}
                    onChange={(event) => update(index, 'recurrence', event.target.value)}
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </label>
                {item.recurrence && item.recurrence !== 'monthly' && (
                  <label>
                    {item.recurrence === 'yearly' ? 'Due month' : 'Quarter starts'}
                    <select value={item.dueMonth || '1'} onChange={(event) => update(index, 'dueMonth', event.target.value)}>
                      {Array.from({ length: 12 }, (_, monthIndex) => (
                        <option key={monthIndex + 1} value={monthIndex + 1}>
                          {new Date(2026, monthIndex, 1).toLocaleString('en-IN', { month: 'long' })}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Classification
                  <select value={item.isEssential ? 'essential' : 'optional'} onChange={(event) => update(index, 'isEssential', event.target.value === 'essential')}>
                    <option value="essential">Essential</option>
                    <option value="optional">Optional</option>
                  </select>
                </label>
                <label>
                  Status
                  <select value={item.isActive === false ? 'inactive' : 'active'} onChange={(event) => update(index, 'isActive', event.target.value === 'active')}>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="fixed-expense-remove"
                  aria-label={`Remove ${item.name || 'fixed expense'}`}
                  onClick={() => remove(index)}
                >
                  <Trash2 size={17} />
                </button>
              </div>
            ))}
          </div>
        )}
    </section>
  );
}
