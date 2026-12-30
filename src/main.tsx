import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { startSession } from './data/session'
import { Root } from './ui/Root'
import { setUpOffline } from './ui/device'
import './ui/styles.css'

const session = startSession()
setUpOffline()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root session={session} />
  </StrictMode>,
)
