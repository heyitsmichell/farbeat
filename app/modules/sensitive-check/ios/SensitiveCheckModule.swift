import ExpoModulesCore
import SensitiveContentAnalysis

private func unavailable() -> Exception {
  Exception(name: "SensitiveCheckUnavailable", description: "The check is not available", code: "ERR_SENSITIVE_UNAVAILABLE")
}

// Nothing here logs: the answer must not leave the app's memory.
private func localFile(_ uri: String) throws -> URL {
  guard let url = URL(string: uri), url.isFileURL else {
    throw Exception(name: "SensitiveCheckNotLocal", description: "Only local files are checked", code: "ERR_SENSITIVE_NOT_LOCAL")
  }
  return url
}

public class SensitiveCheckModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SensitiveCheck")

    // Without the entitlement the system answers .disabled.
    Function("policy") { () -> String in
      if #available(iOS 17.0, *) {
        switch SCSensitivityAnalyzer().analysisPolicy {
        case .simpleInterventions: return "simple"
        case .descriptiveInterventions: return "descriptive"
        default: return "off"
        }
      }
      return "off"
    }

    AsyncFunction("checkImage") { (uri: String) async throws -> Bool in
      let url = try localFile(uri)
      if #available(iOS 17.0, *) {
        return try await SCSensitivityAnalyzer().analyzeImage(at: url).isSensitive
      }
      throw unavailable()
    }

    AsyncFunction("checkVideo") { (uri: String) async throws -> Bool in
      let url = try localFile(uri)
      if #available(iOS 17.0, *) {
        let handler = SCSensitivityAnalyzer().videoAnalysis(forFileAt: url)
        return try await handler.hasSensitiveContent().isSensitive
      }
      throw unavailable()
    }
  }
}
