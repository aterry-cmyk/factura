import LoroKit
import LoroRoot
import ShotKit
import SwiftUI

// Draws the assembled app in each of its worlds: `swift run ShotsRoot [folder] [name filter]`.
@MainActor let gallery: [Shot] = [
  Shot("00-signed-out") { RootView(app: AppModel(service: SampleService(failWith: APIError(code: "signed_out", status: 401)))) },
  Shot("01-offline") { RootView(app: AppModel(service: SampleService(failWith: .offline))) },
  Shot("02-setup") { RootView(app: { var me = Sample.me; me.settings.onboarded = false; return AppModel(service: SampleService(), me: me) }()) },
  Shot("03-home", dark: true) { RootView(app: AppModel(service: SampleService(), me: Sample.me)) },
]

MainActor.assumeIsolated { Shots.run(gallery) }
