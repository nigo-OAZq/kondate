import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { openRepository } from './data/repository'
import { App } from './ui/App'
import './ui/styles.css'

const repository = openRepository()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App repository={repository} />
  </StrictMode>,
)
