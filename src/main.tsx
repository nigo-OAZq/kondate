import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { openRepository } from './data/repository'
import { App } from './ui/App'
import { setUpOffline } from './ui/device'
import './ui/styles.css'

const repository = openRepository()
setUpOffline()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App repository={repository} />
  </StrictMode>,
)
