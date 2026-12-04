import { describe, expect, it, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  )
})

describe('App', () => {
  it('compresses the default example and shows stats', () => {
    render(<App />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('LZW compression')
    // TOBEORNOT example → 16 codes
    expect(screen.getByText('Codes').nextSibling).toHaveTextContent('16')
  })

  it('decompresses decimal codes back to text', async () => {
    render(<App />)
    await userEvent.click(screen.getByRole('tab', { name: 'Decompress' }))
    fireEvent.change(screen.getByLabelText('Compressed input'), {
      target: { value: '84 79 66 69 79 82 78 79 84 256 258 260 265 259 261 263' },
    })
    expect(await screen.findByText('TOBEORNOTTOBEORTOBEORNOT')).toBeInTheDocument()
  })

  it('shows a clear error for bad input', async () => {
    render(<App />)
    await userEvent.click(screen.getByRole('tab', { name: 'Decompress' }))
    fireEvent.change(screen.getByLabelText('Compressed input'), { target: { value: '65 999' } })
    expect(await screen.findByRole('alert')).toHaveTextContent(/dictionary only has/)
  })

  it('steps through the visualizer', async () => {
    render(<App />)
    await userEvent.click(screen.getByRole('button', { name: 'Next step' }))
    expect(screen.getByText(/Step 1 \//)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Jump to end' }))
    expect(screen.getByText(/End of input/)).toBeInTheDocument()
  })

  it('saves to history and restores with undo after clear', async () => {
    render(<App />)
    await userEvent.click(screen.getByRole('button', { name: 'Save to history' }))
    const aside = screen.getByRole('complementary')
    expect(within(aside).getByText('TOBEORNOTTOBEORTOBEORNOT')).toBeInTheDocument()
    await userEvent.click(within(aside).getByRole('button', { name: /Clear/ }))
    expect(within(aside).queryByText('TOBEORNOTTOBEORTOBEORNOT')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(within(aside).getByText('TOBEORNOTTOBEORTOBEORNOT')).toBeInTheDocument()
  })
})
