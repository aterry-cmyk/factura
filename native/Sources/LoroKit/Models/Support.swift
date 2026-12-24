import Foundation

// Writing to the Loro team from Más → Soporte, and reading their answers (GET and POST /api/support).

/// What a message is about.
public enum SupportTopic: String, Codable, CaseIterable, Hashable, Sendable {
  case problem, question, idea

  /// A topic this build doesn't know reads as a problem: the server's own default.
  public init(from decoder: Decoder) throws {
    let raw = try? decoder.singleValueContainer().decode(String.self)
    self = raw.flatMap(SupportTopic.init(rawValue:)) ?? .problem
  }
}

/// Where a message stands with the team.
public enum SupportStatus: String, Codable, Hashable, Sendable {
  case open, answered, closed

  /// A status this build doesn't know reads as still open, so nothing looks finished that isn't.
  public init(from decoder: Decoder) throws {
    let raw = try? decoder.singleValueContainer().decode(String.self)
    self = raw.flatMap(SupportStatus.init(rawValue:)) ?? .open
  }
}

/// One message he sent, and the team's answer when there is one.
public struct SupportTicket: Codable, Identifiable, Equatable, Sendable {
  public var id: String
  /// "S-0012": what he and the team both call it.
  public var number: String
  public var topic: SupportTopic
  public var message: String
  public var status: SupportStatus
  /// The team's answer; "" until there is one.
  public var reply: String
  /// ISO timestamps, as the server sends them.
  public var createdAt: String
  public var answeredAt: String?

  public init(id: String, number: String, topic: SupportTopic = .problem, message: String, status: SupportStatus = .open, reply: String = "", createdAt: String, answeredAt: String? = nil) {
    self.id = id; self.number = number; self.topic = topic; self.message = message; self.status = status
    self.reply = reply; self.createdAt = createdAt; self.answeredAt = answeredAt
  }

  // Only the id and the words are a must: a ticket with a missing extra still shows.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    message = try c.decode(String.self, forKey: .message)
    number = try c.decodeIfPresent(String.self, forKey: .number) ?? ""
    topic = try c.decodeIfPresent(SupportTopic.self, forKey: .topic) ?? .problem
    status = try c.decodeIfPresent(SupportStatus.self, forKey: .status) ?? .open
    reply = try c.decodeIfPresent(String.self, forKey: .reply) ?? ""
    createdAt = try c.decodeIfPresent(String.self, forKey: .createdAt) ?? ""
    answeredAt = try c.decodeIfPresent(String.self, forKey: .answeredAt)
  }
}

/// What goes to POST /api/support. The last three say what he was using, so the team doesn't have to ask.
public struct SupportBody: Codable, Equatable, Sendable {
  public var message: String
  public var topic: SupportTopic
  /// Where he was in the app, in words.
  public var screen: String?
  public var appVersion: String?
  public var device: String?
  public init(message: String, topic: SupportTopic = .problem, screen: String? = nil, appVersion: String? = nil, device: String? = nil) {
    self.message = message; self.topic = topic; self.screen = screen; self.appVersion = appVersion; self.device = device
  }
}

/// The server took the message: its id, and the number it goes by.
public struct SupportSent: Codable, Equatable, Sendable {
  public var id: String
  public var number: String
  public init(id: String, number: String) { self.id = id; self.number = number }

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    number = try c.decodeIfPresent(String.self, forKey: .number) ?? ""
  }
}
