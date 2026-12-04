import { observeComposeWindows } from './composeObserver.js'
import { installSendHandlers } from './sendHandler.js'
import { installSentMarks } from './sentMarks.js'
import { startPolling } from './overviewClient.js'
import { watchSenderView } from './senderView.js'
import { mountWidget } from './widget/mount.jsx'

installSendHandlers()
observeComposeWindows()
installSentMarks()
mountWidget()
startPolling()
watchSenderView()
