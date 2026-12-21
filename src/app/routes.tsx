import { Route, Routes, useLocation, useParams } from 'react-router-dom'
import { games, levels } from '../domain/models'
import { Lobby, Placeholder } from '../pages/ShellPages'
import { CreateDeckPage } from '../pages/CreateDeckPage'
import { CardStudioPage, DeckDetailPage, DeckLibrary, GameSelectPage, LevelMapPage } from '../pages/DeckPages'
import { LinkGamePage, GameResultPage } from '../pages/LinkGamePages'
import { Match3GamePage } from '../pages/Match3GamePage'
import { AppShell } from './AppShell'

function GameRoute({ title }: { title: string }) {
  const { game, level } = useParams()
  const location = useLocation()
  const valid = games.some(id => id === game) &&
    (level === undefined || levels.some(id => String(id) === level))
  if (valid && !level) return <LevelMapPage />
  if (valid && level) {
    return location.pathname.includes('/result/')
      ? <GameResultPage />
      : game === 'link' ? <LinkGamePage /> : <Match3GamePage />
  }
  return <Placeholder title={valid ? title : undefined} />
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Lobby />} />
        <Route path="decks" element={<DeckLibrary />} />
        <Route path="create" element={<CreateDeckPage />} />
        <Route path="studio" element={<CardStudioPage />} />
        <Route path="decks/:deckId" element={<DeckDetailPage />} />
        <Route path="games" element={<GameSelectPage />} />
        <Route path="games/:game/levels" element={<GameRoute title="关卡地图" />} />
        <Route path="games/:game/play/:level" element={<GameRoute title="游戏" />} />
        <Route path="games/:game/result/:level" element={<GameRoute title="结算" />} />
        <Route path="*" element={<Placeholder />} />
      </Route>
    </Routes>
  )
}
