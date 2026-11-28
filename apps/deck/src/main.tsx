import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'

import { createDeckClient } from './client.ts'

const client = createDeckClient()

function App() {
  const [status, setStatus] = useState('connecting')

  useEffect(() => client.subscribe((state) => setStatus(state.status)), [])
  useEffect(() => {
    client.start()
    return () => client.stop()
  }, [])

  return <div class="boot">Deck · {status}</div>
}

const root = document.getElementById('app')
if (root !== null) render(<App />, root)
