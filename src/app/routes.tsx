import { Route, Routes, useParams, useSearchParams } from 'react-router-dom'
import { games, levels } from '../domain/models'
import { DeckLoader } from '../components/DeckLoader'
import { Lobby, Placeholder } from '../pages/ShellPages'
import { CreateDeckPage } from '../pages/CreateDeckPage'
import { CardStudioPage, DeckDetailPage, DeckLibrary, GameSelectPage, LevelMapPage } from '../pages/DeckPages'
import { LinkGamePage, GameResultPage } from '../pages/LinkGamePages'
import { Match3GamePage } from '../pages/Match3GamePage'
import { AppShell } from './AppShell'

function GameRoute({ result = false }: { result?: boolean }) {
  const params = useParams()
  const [search] = useSearchParams()
  const game = games.find(id => id === params.game)
  const level = levels.find(id => String(id) === params.level)
  const deckId = search.get('deck') ?? ''
  if (!game || (params.level && !level)) return <Placeholder />
  return <DeckLoader id={deckId} key={`${deckId}:${game}:${level}`}>{deck => {
    if (!level) return <LevelMapPage game={game} deck={deck} />
    if (result) return <GameResultPage game={game} level={level} deck={deck} />
    return game === 'link' ? <LinkGamePage level={level} deck={deck} /> : <Match3GamePage level={level} deck={deck} />
  }}</DeckLoader>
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
        <Route path="games/:game/levels" element={<GameRoute />} />
        <Route path="games/:game/play/:level" element={<GameRoute />} />
        <Route path="games/:game/result/:level" element={<GameRoute result />} />
        <Route path="*" element={<Placeholder />} />
      </Route>
    </Routes>
  )
}
