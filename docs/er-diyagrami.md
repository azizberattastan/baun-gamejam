# Veri modeli ve ER diyagramı

Bu belge `prisma/schema.prisma` dosyasındaki **72 modelin tamamını** kapsar. Diyagramlar şemadan
üretilmiştir; okunabilir olsun diye modüllere bölünmüştür. Başka modülden gelen varlıklar (çoğunlukla
`User` ve `Event`) o diyagramda yalnızca ad olarak görünür; alanları kendi bölümündedir.

## 1. Okuma kılavuzu

- `PK` birincil anahtar, `FK` yabancı anahtar, `UK` tekil (unique) alan.
- İlişki etiketi: yabancı anahtar alanı ve silme davranışı (`Cascade`, `Restrict`, `SetNull`).
  `Restrict (varsayılan)`: şemada `onDelete` yazılmamış zorunlu ilişki — PostgreSQL silmeyi reddeder.
- `||--o{` bire-çok, `||--o|` bire-bir (yabancı anahtar tekil), `|o--o{` isteğe bağlı ilişki.
- Birincil anahtarlar `cuid()` ile üretilen metinlerdir (sıralı sayı değildir; adres tahmin edilemez).
  İstisnalar: `Session.id` oturum anahtarının SHA-256 özetidir; `SystemSetting.key` ve `RateLimit.key`
  doğal anahtardır.
- Para alanları `Decimal` (kuruş hassasiyeti), tarih alanları `DateTime` (UTC) tipindedir.

### Normalizasyon notları

Model üçüncü normal formdadır; bilinçli istisnalar şunlardır ve her biri bir iş kuralını korur:

| Kopya / anlık görüntü | Neden |
| --- | --- |
| `Earning.hourlyRate`, `Earning.amount` | Hakediş onaylandığı andaki ücret kopyalanır; tarife sonradan değişse de onaylı hakediş bozulmaz (kabul testi 16). |
| `Certificate.recipientName`, `title`, `body`, `style` | Belge verildiği andaki metin ve tasarımla saklanır; şablon ya da kişinin adı değişse de belge değişmez. |
| `Application.fullName`, `studentNo`, `phone`, `email` | Başvuru formundaki beyan, hesaptaki bilgiden bağımsız bir kayıttır. |
| `GameResult` (sıra, puan, kriter dökümü) | Sonuç kesinleştirildiği an hesaplanıp yazılır; sonradan yeniden hesaplanmaz. |
| `TeamMember.eventId` | "Bir katılımcı bir etkinlikte tek takımda" kuralının veritabanı kısıtıyla (`@@unique([eventId, userId])`) sağlanabilmesi için takımın etkinliği üye satırında da tutulur. |
| `EventTheme` sürümleri | Tema değişikliği yeni satır oluşturur; eski sürümler silinmez (kabul testi 20). |

## 2. Diyagramlar

### 2.1 Kimlik ve yetki

```mermaid
erDiagram
  User {
    string id PK
    string email UK
    string passwordHash
    string firstName
    string lastName
    string phone "boş olabilir"
    string studentNo UK "boş olabilir"
    boolean isSystemAdmin
    boolean isActive
    boolean mustChangePassword
    boolean isDemo "sentetik örnek hesap: e-posta gönderilmez"
    datetime emailVerifiedAt "boş olabilir"
    string bio "boş olabilir"
    string github "boş olabilir"
    string portfolio "boş olabilir"
    datetime deactivatedAt "boş olabilir"
    string deactivationReason "boş olabilir"
    datetime anonymizedAt "boş olabilir"
    datetime createdAt
    datetime updatedAt
  }
  Session {
    string id PK
    string userId FK
    datetime expiresAt
    datetime revokedAt "boş olabilir"
    string ip "boş olabilir"
    string userAgent "boş olabilir"
    datetime createdAt
  }
  AuthToken {
    string id PK
    string tokenHash UK
    AuthTokenType type
    string userId FK
    datetime expiresAt
    datetime usedAt "boş olabilir"
    datetime createdAt
  }
  LoginAttempt {
    string id PK
    string email
    string ip
    boolean success
    datetime createdAt
  }
  EventMember {
    string id PK
    string eventId FK
    string userId FK
    EventRole role
    string title "boş olabilir"
    boolean isPublic
    datetime createdAt
  }
  User ||--o{ Session : "userId · Cascade"
  User ||--o{ AuthToken : "userId · Cascade"
  Event ||--o{ EventMember : "eventId · Cascade"
  User ||--o{ EventMember : "userId · Cascade"
```

Bileşik tekil anahtarlar: `EventMember(eventId, userId, role)`.

### 2.2 Etkinlik ve görsel tema

```mermaid
erDiagram
  Event {
    string id PK
    string slug UK
    string name
    int year
    string tagline "boş olabilir"
    string description
    string location
    string contactEmail
    string contactPhone "boş olabilir"
    string rules "boş olabilir"
    EventStatus status
    int quotaProgrammer
    int quotaDesigner
    int_dizi priorityClassYears
    decimal priorityClassBonus
    decimal priorityRejectedBonus
    int confirmDays
    datetime creativeDeadline "boş olabilir"
    int teamCount
    int teamProgrammers
    int teamDesigners
    datetime teamsPublishedAt "boş olabilir"
    int attendanceThreshold
    int lateAfterMinutes
    boolean lateCountsAsPresent
    datetime applicationStart
    datetime applicationEnd
    datetime trainingStart "boş olabilir"
    datetime trainingEnd "boş olabilir"
    datetime jamStart "boş olabilir"
    datetime jamEnd "boş olabilir"
    datetime resultsAt "boş olabilir"
    datetime voteStartsAt "boş olabilir"
    datetime voteEndsAt "boş olabilir"
    datetime resultsFinalizedAt "boş olabilir"
    string resultsFinalizedById "boş olabilir"
    datetime resultsNotifiedAt "boş olabilir"
    string jamTheme "boş olabilir"
    datetime themeRevealAt "boş olabilir"
    string copiedFromId FK "boş olabilir"
    string activeThemeId FK, UK "boş olabilir"
    datetime createdAt
    datetime updatedAt
  }
  EventTheme {
    string id PK
    string eventId FK
    int version
    string primaryColor
    string accentColor
    string backgroundStyle
    string fontFamily
    string logoUrl "boş olabilir"
    string coverUrl "boş olabilir"
    string logoFileId "boş olabilir"
    string coverFileId "boş olabilir"
    json layout
    datetime createdAt
  }
  Sponsor {
    string id PK
    string eventId FK
    string name
    string logoUrl "boş olabilir"
    string url "boş olabilir"
    string tier
    int sortOrder
    string logoFileId "boş olabilir"
    decimal cashAmount "boş olabilir"
    string inKindNote "boş olabilir"
    decimal inKindValue "boş olabilir"
    boolean isPublic
  }
  FaqItem {
    string id PK
    string eventId FK
    string question
    string answer
    int sortOrder
  }
  Event |o--o{ Event : "copiedFromId · SetNull"
  EventTheme |o--o| Event : "activeThemeId · SetNull"
  Event ||--o{ EventTheme : "eventId · Cascade"
  Event ||--o{ Sponsor : "eventId · Cascade"
  Event ||--o{ FaqItem : "eventId · Cascade"
```

Bileşik tekil anahtarlar: `EventTheme(eventId, version)`.

### 2.3 Başvuru, değerlendirme ve dosyalar

```mermaid
erDiagram
  Faculty {
    string id PK
    string name UK
    boolean isActive
  }
  Department {
    string id PK
    string facultyId FK
    string name
    boolean isActive
  }
  ApplicationFieldConfig {
    string id PK
    string eventId FK
    string key
    string label
    boolean visible
    boolean required
    int sortOrder
  }
  Application {
    string id PK
    string eventId FK
    string userId FK
    string fullName
    string studentNo
    string phone
    string email
    string facultyId FK
    string departmentId FK
    int classYear
    decimal gpa
    ApplicantCategory category
    string transcriptFileId FK, UK
    string github "boş olabilir"
    string portfolio "boş olabilir"
    string experience "boş olabilir"
    string technologies "boş olabilir"
    string motivation "boş olabilir"
    ApplicationStatus status
    boolean studentVerified
    decimal totalScore "boş olabilir"
    string decisionReason "boş olabilir"
    boolean manualOverride
    string decidedById FK "boş olabilir"
    datetime decidedAt "boş olabilir"
    datetime confirmDeadline "boş olabilir"
    datetime respondedAt "boş olabilir"
    datetime createdAt
    datetime updatedAt
  }
  EvaluationCriterion {
    string id PK
    string eventId FK
    string name
    decimal weight
    int maxScore
    int sortOrder
  }
  ApplicationScore {
    string id PK
    string applicationId FK
    string criterionId FK
    string organizerId FK
    int score
    datetime updatedAt
  }
  ApplicationNote {
    string id PK
    string applicationId FK
    string authorId FK
    string body
    datetime createdAt
  }
  StoredFile {
    string id PK
    string ownerId FK
    string kind
    string originalName
    string storedName UK
    string mimeType
    int size
    string sha256
    FileVisibility visibility
    datetime createdAt
    datetime purgedAt "boş olabilir"
  }
  Faculty ||--o{ Department : "facultyId · Restrict"
  Event ||--o{ ApplicationFieldConfig : "eventId · Cascade"
  Event ||--o{ Application : "eventId · Restrict"
  User ||--o{ Application : "userId · Restrict"
  Faculty ||--o{ Application : "facultyId · Restrict (varsayılan)"
  Department ||--o{ Application : "departmentId · Restrict (varsayılan)"
  StoredFile ||--o| Application : "transcriptFileId · Restrict (varsayılan)"
  User |o--o{ Application : "decidedById · SetNull"
  Event ||--o{ EvaluationCriterion : "eventId · Cascade"
  Application ||--o{ ApplicationScore : "applicationId · Cascade"
  EvaluationCriterion ||--o{ ApplicationScore : "criterionId · Cascade"
  User ||--o{ ApplicationScore : "organizerId · Restrict"
  Application ||--o{ ApplicationNote : "applicationId · Cascade"
  User ||--o{ ApplicationNote : "authorId · Restrict"
  User ||--o{ StoredFile : "ownerId · Restrict"
```

Bileşik tekil anahtarlar: `Department(facultyId, name)`, `ApplicationFieldConfig(eventId, key)`, `Application(eventId, userId)`, `Application(eventId, studentNo)`, `EvaluationCriterion(eventId, name)`, `ApplicationScore(applicationId, criterionId, organizerId)`.

### 2.4 Eğitim, yoklama ve hakediş

```mermaid
erDiagram
  Training {
    string id PK
    string eventId FK
    string title
    string description "boş olabilir"
    string location
    datetime startsAt
    int plannedMinutes
    int actualMinutes "boş olabilir"
    datetime durationApprovedAt "boş olabilir"
    string durationApprovedById "boş olabilir"
    string qrSecret
    datetime qrOpenUntil "boş olabilir"
    datetime createdAt
    datetime updatedAt
  }
  TrainingInstructor {
    string id PK
    string trainingId FK
    string userId FK
    TrainerRole role
    decimal hourlyRate "boş olabilir"
  }
  FeeRate {
    string id PK
    string eventId FK
    string userId FK "boş olabilir"
    TrainerRole role
    decimal hourlyRate
    datetime updatedAt
  }
  Earning {
    string id PK
    string trainingId FK
    string userId FK
    TrainerRole role
    int minutes
    decimal hourlyRate
    decimal amount
    EarningStatus status
    datetime approvedAt "boş olabilir"
    datetime paidAt "boş olabilir"
    string paymentNote "boş olabilir"
    datetime createdAt
  }
  EarningAdjustment {
    string id PK
    string earningId FK
    string actorId
    int oldMinutes
    int newMinutes
    decimal oldAmount
    decimal newAmount
    string reason
    datetime createdAt
  }
  TrainingMaterial {
    string id PK
    string trainingId FK
    string authorId
    MaterialKind kind
    string title
    string url "boş olabilir"
    string body "boş olabilir"
    datetime createdAt
  }
  TrainingQuestion {
    string id PK
    string trainingId FK
    string authorId FK
    string body
    string answer "boş olabilir"
    string answeredById "boş olabilir"
    datetime answeredAt "boş olabilir"
    datetime createdAt
  }
  TrainingRating {
    string id PK
    string trainingId FK
    string userId FK
    int rating
    string comment "boş olabilir"
    datetime createdAt
  }
  AttendanceRecord {
    string id PK
    string trainingId FK
    string userId FK
    AttendanceStatus status
    string method
    string markedById "boş olabilir"
    datetime createdAt
    datetime updatedAt
  }
  AttendanceChange {
    string id PK
    string recordId FK
    string actorId
    AttendanceStatus oldStatus "boş olabilir"
    AttendanceStatus newStatus
    string reason "boş olabilir"
    datetime createdAt
  }
  Event ||--o{ Training : "eventId · Cascade"
  Training ||--o{ TrainingInstructor : "trainingId · Cascade"
  User ||--o{ TrainingInstructor : "userId · Cascade"
  Event ||--o{ FeeRate : "eventId · Cascade"
  User |o--o{ FeeRate : "userId · Cascade"
  Training ||--o{ Earning : "trainingId · Restrict"
  User ||--o{ Earning : "userId · Restrict"
  Earning ||--o{ EarningAdjustment : "earningId · Cascade"
  Training ||--o{ TrainingMaterial : "trainingId · Cascade"
  Training ||--o{ TrainingQuestion : "trainingId · Cascade"
  User ||--o{ TrainingQuestion : "authorId · Cascade"
  Training ||--o{ TrainingRating : "trainingId · Cascade"
  User ||--o{ TrainingRating : "userId · Cascade"
  Training ||--o{ AttendanceRecord : "trainingId · Cascade"
  User ||--o{ AttendanceRecord : "userId · Cascade"
  AttendanceRecord ||--o{ AttendanceChange : "recordId · Cascade"
```

Bileşik tekil anahtarlar: `TrainingInstructor(trainingId, userId)`, `Earning(trainingId, userId)`, `TrainingRating(trainingId, userId)`, `AttendanceRecord(trainingId, userId)`.

### 2.5 Yaratıcı girdiler, takımlar ve takım alanı

```mermaid
erDiagram
  CreativeField {
    string id PK
    string eventId FK
    string label
    CreativeType type
    int sortOrder
  }
  CreativeInput {
    string id PK
    string fieldId FK
    string userId FK
    string value
    datetime updatedAt
  }
  Team {
    string id PK
    string eventId FK
    string name
    string description "boş olabilir"
    string logoUrl "boş olabilir"
    datetime createdAt
    string repoUrl "boş olabilir"
  }
  TeamMember {
    string id PK
    string teamId FK
    string eventId
    string userId FK
    ApplicantCategory category
    datetime joinedAt
  }
  TeamGeneration {
    string id PK
    string eventId FK
    string actorId
    string seed
    json config
    json result
    datetime appliedAt "boş olabilir"
    datetime createdAt
  }
  TeamChange {
    string id PK
    string eventId FK
    string actorId
    string userId
    string fromTeam "boş olabilir"
    string toTeam "boş olabilir"
    string reason
    datetime createdAt
  }
  TeamPost {
    string id PK
    string teamId FK
    string authorId FK
    string body
    datetime createdAt
  }
  TeamTask {
    string id PK
    string teamId FK
    string title
    string description "boş olabilir"
    TaskStatus status
    string assigneeId FK "boş olabilir"
    string createdById
    datetime createdAt
    datetime updatedAt
  }
  Devlog {
    string id PK
    string teamId FK
    string authorId FK
    string title
    string body
    datetime createdAt
  }
  SupportRequest {
    string id PK
    string eventId FK
    string teamId FK
    string authorId FK
    string subject
    string body
    SupportStatus status
    string handlerId "boş olabilir"
    datetime createdAt
    datetime resolvedAt "boş olabilir"
  }
  SupportReply {
    string id PK
    string requestId FK
    string authorId FK
    string body
    datetime createdAt
  }
  Event ||--o{ CreativeField : "eventId · Cascade"
  CreativeField ||--o{ CreativeInput : "fieldId · Cascade"
  User ||--o{ CreativeInput : "userId · Cascade"
  Event ||--o{ Team : "eventId · Cascade"
  Team ||--o{ TeamMember : "teamId · Cascade"
  User ||--o{ TeamMember : "userId · Cascade"
  Event ||--o{ TeamGeneration : "eventId · Cascade"
  Event ||--o{ TeamChange : "eventId · Cascade"
  Team ||--o{ TeamPost : "teamId · Cascade"
  User ||--o{ TeamPost : "authorId · Cascade"
  Team ||--o{ TeamTask : "teamId · Cascade"
  User |o--o{ TeamTask : "assigneeId · SetNull"
  Team ||--o{ Devlog : "teamId · Cascade"
  User ||--o{ Devlog : "authorId · Cascade"
  Event ||--o{ SupportRequest : "eventId · Cascade"
  Team ||--o{ SupportRequest : "teamId · Cascade"
  User ||--o{ SupportRequest : "authorId · Cascade"
  SupportRequest ||--o{ SupportReply : "requestId · Cascade"
  User ||--o{ SupportReply : "authorId · Cascade"
```

Bileşik tekil anahtarlar: `CreativeInput(fieldId, userId)`, `Team(eventId, name)`, `TeamMember(eventId, userId)`.

### 2.6 Game Jam: oyun ve teslim

```mermaid
erDiagram
  DeadlineExtension {
    string id PK
    string eventId FK
    string actorId
    datetime oldEnd
    datetime newEnd
    string reason
    datetime createdAt
  }
  Game {
    string id PK
    string eventId FK
    string teamId FK, UK
    string slug UK
    string title
    string description
    string genre "boş olabilir"
    string engine "boş olabilir"
    string technologies "boş olabilir"
    string trailerUrl "boş olabilir"
    string sourceUrl "boş olabilir"
    string instructions "boş olabilir"
    GameStatus status
    string finalSubmissionId FK, UK "boş olabilir"
    datetime publishedAt "boş olabilir"
    string publishedById "boş olabilir"
    datetime createdAt
    datetime updatedAt
  }
  GameSubmission {
    string id PK
    string gameId FK
    int version
    string submittedById
    string notes "boş olabilir"
    string downloadUrl "boş olabilir"
    string playToken UK "boş olabilir"
    int buildFiles "boş olabilir"
    int buildBytes "boş olabilir"
    datetime createdAt
  }
  GameCredit {
    string id PK
    string gameId FK
    string userId FK
    string role
  }
  GameImage {
    string id PK
    string gameId FK
    string fileId FK, UK
    GameImageKind kind
    int sortOrder
    datetime createdAt
  }
  Event ||--o{ DeadlineExtension : "eventId · Cascade"
  Event ||--o{ Game : "eventId · Restrict"
  Team ||--o| Game : "teamId · Restrict"
  GameSubmission |o--o| Game : "finalSubmissionId · SetNull"
  Game ||--o{ GameSubmission : "gameId · Cascade"
  Game ||--o{ GameCredit : "gameId · Cascade"
  User ||--o{ GameCredit : "userId · Cascade"
  Game ||--o{ GameImage : "gameId · Cascade"
  StoredFile ||--o| GameImage : "fileId · Cascade"
```

Bileşik tekil anahtarlar: `GameSubmission(gameId, version)`, `GameCredit(gameId, userId)`.

### 2.7 Jüri, sonuçlar ve halk oylaması

```mermaid
erDiagram
  JuryCriterion {
    string id PK
    string eventId FK
    string name
    string description "boş olabilir"
    decimal weight
    int minScore
    int maxScore
    int sortOrder
  }
  JuryEvaluation {
    string id PK
    string eventId FK
    string gameId FK
    string jurorId FK
    string submissionId FK "boş olabilir"
    JuryEvaluationStatus status
    string feedback "boş olabilir"
    string privateNote "boş olabilir"
    datetime submittedAt "boş olabilir"
    datetime createdAt
    datetime updatedAt
  }
  JuryScore {
    string id PK
    string evaluationId FK
    string criterionId FK
    int score
  }
  AwardCategory {
    string id PK
    string eventId FK
    string name
    string description "boş olabilir"
    AwardKind kind
    string criterionId FK "boş olabilir"
    int places
    int sortOrder
  }
  Award {
    string id PK
    string categoryId FK
    string gameId FK
    int place
    decimal value "boş olabilir"
    string note "boş olabilir"
    datetime createdAt
  }
  GameResult {
    string id PK
    string eventId FK
    string gameId FK, UK
    int rank
    decimal finalScore
    int jurorCount
    int voteCount
    string tieBreak "boş olabilir"
    json breakdown
    datetime createdAt
  }
  PublicVote {
    string id PK
    string eventId FK
    string userId FK
    string gameId FK
    datetime createdAt
    datetime updatedAt
  }
  Event ||--o{ JuryCriterion : "eventId · Cascade"
  Event ||--o{ JuryEvaluation : "eventId · Cascade"
  Game ||--o{ JuryEvaluation : "gameId · Cascade"
  User ||--o{ JuryEvaluation : "jurorId · Restrict"
  GameSubmission |o--o{ JuryEvaluation : "submissionId · SetNull"
  JuryEvaluation ||--o{ JuryScore : "evaluationId · Cascade"
  JuryCriterion ||--o{ JuryScore : "criterionId · Cascade"
  Event ||--o{ AwardCategory : "eventId · Cascade"
  JuryCriterion |o--o{ AwardCategory : "criterionId · Restrict"
  AwardCategory ||--o{ Award : "categoryId · Cascade"
  Game ||--o{ Award : "gameId · Cascade"
  Event ||--o{ GameResult : "eventId · Cascade"
  Game ||--o| GameResult : "gameId · Cascade"
  Event ||--o{ PublicVote : "eventId · Cascade"
  User ||--o{ PublicVote : "userId · Cascade"
  Game ||--o{ PublicVote : "gameId · Cascade"
```

Bileşik tekil anahtarlar: `JuryCriterion(eventId, name)`, `JuryEvaluation(gameId, jurorId)`, `JuryScore(evaluationId, criterionId)`, `AwardCategory(eventId, name)`, `Award(categoryId, gameId)`, `PublicVote(eventId, userId)`.

### 2.8 Duyuru, bildirim ve e-posta

```mermaid
erDiagram
  Announcement {
    string id PK
    string eventId FK
    string authorId FK
    string title
    string body
    string_dizi audience
    boolean isPublic
    boolean sendEmail
    boolean pinned
    datetime publishAt "boş olabilir"
    datetime dispatchedAt "boş olabilir"
    datetime createdAt
    datetime updatedAt
  }
  Notification {
    string id PK
    string userId FK
    string eventId FK "boş olabilir"
    string kind
    string title
    string body "boş olabilir"
    string href "boş olabilir"
    string announcementId FK "boş olabilir"
    string dedupeKey "boş olabilir"
    datetime readAt "boş olabilir"
    datetime createdAt
  }
  EmailTemplate {
    string id PK
    string scope
    string key
    string subject
    string body
    string updatedById "boş olabilir"
    datetime updatedAt
  }
  ReminderRule {
    string id PK
    string eventId FK
    ReminderKind kind
    boolean enabled
    int hoursBefore
    boolean sendEmail
  }
  EmailOutbox {
    string id PK
    string eventId "boş olabilir"
    string to
    string subject
    string body
    string template
    EmailStatus status "PENDING, SENT, FAILED, SKIPPED"
    int attempts
    string lastError "boş olabilir"
    datetime sentAt "boş olabilir"
    datetime createdAt
  }
  Event ||--o{ Announcement : "eventId · Cascade"
  User ||--o{ Announcement : "authorId · Restrict"
  User ||--o{ Notification : "userId · Cascade"
  Event |o--o{ Notification : "eventId · Cascade"
  Announcement |o--o{ Notification : "announcementId · Cascade"
  Event ||--o{ ReminderRule : "eventId · Cascade"
```

Bileşik tekil anahtarlar: `Notification(userId, dedupeKey)`, `EmailTemplate(scope, key)`, `ReminderRule(eventId, kind)`.

### 2.9 Medya ve sosyal paylaşım

```mermaid
erDiagram
  MediaAlbum {
    string id PK
    string eventId FK
    string title
    string description "boş olabilir"
    string createdById
    datetime createdAt
  }
  MediaPost {
    string id PK
    string eventId FK
    string authorId FK
    string albumId FK "boş olabilir"
    MediaKind kind
    string fileId FK, UK
    string caption "boş olabilir"
    MediaVisibility visibility
    MediaStatus status
    string hiddenReason "boş olabilir"
    string hiddenById "boş olabilir"
    datetime hiddenAt "boş olabilir"
    int width "boş olabilir"
    int height "boş olabilir"
    datetime createdAt
  }
  MediaLike {
    string id PK
    string postId FK
    string userId FK
    datetime createdAt
  }
  MediaComment {
    string id PK
    string postId FK
    string authorId FK
    string body
    MediaStatus status
    string hiddenById "boş olabilir"
    datetime createdAt
  }
  MediaTag {
    string id PK
    string postId FK
    string userId FK "boş olabilir"
    string teamId FK "boş olabilir"
    datetime createdAt
  }
  MediaReport {
    string id PK
    string eventId FK
    string postId FK "boş olabilir"
    string commentId FK "boş olabilir"
    string reporterId FK
    ReportReason reason
    string note "boş olabilir"
    ReportStatus status
    string resolvedById "boş olabilir"
    datetime resolvedAt "boş olabilir"
    datetime createdAt
  }
  Event ||--o{ MediaAlbum : "eventId · Cascade"
  Event ||--o{ MediaPost : "eventId · Cascade"
  User ||--o{ MediaPost : "authorId · Cascade"
  MediaAlbum |o--o{ MediaPost : "albumId · SetNull"
  StoredFile ||--o| MediaPost : "fileId · Restrict"
  MediaPost ||--o{ MediaLike : "postId · Cascade"
  User ||--o{ MediaLike : "userId · Cascade"
  MediaPost ||--o{ MediaComment : "postId · Cascade"
  User ||--o{ MediaComment : "authorId · Cascade"
  MediaPost ||--o{ MediaTag : "postId · Cascade"
  User |o--o{ MediaTag : "userId · Cascade"
  Team |o--o{ MediaTag : "teamId · Cascade"
  Event ||--o{ MediaReport : "eventId · Cascade"
  MediaPost |o--o{ MediaReport : "postId · Cascade"
  MediaComment |o--o{ MediaReport : "commentId · Cascade"
  User ||--o{ MediaReport : "reporterId · Cascade"
```

Bileşik tekil anahtarlar: `MediaAlbum(eventId, title)`, `MediaLike(postId, userId)`, `MediaTag(postId, userId)`, `MediaTag(postId, teamId)`, `MediaReport(postId, reporterId)`, `MediaReport(commentId, reporterId)`.

### 2.10 Sertifika ve belgeler

```mermaid
erDiagram
  CertificateTemplate {
    string id PK
    string eventId FK
    CertificateKind kind
    boolean enabled
    string title
    string body
    string design
    string signer1Name "boş olabilir"
    string signer1Title "boş olabilir"
    string signer2Name "boş olabilir"
    string signer2Title "boş olabilir"
    int minAttendance "boş olabilir"
    boolean requireSubmission
    int minCount
    boolean autoIssue
    datetime updatedAt
  }
  Certificate {
    string id PK
    string number UK
    string eventId FK
    string userId FK
    CertificateKind kind
    string refKey
    string activeKey UK "boş olabilir"
    string recipientName
    string title
    string body
    json style
    datetime issuedAt
    string issuedById "boş olabilir"
    string overrideNote "boş olabilir"
    datetime revokedAt "boş olabilir"
    string revokedById "boş olabilir"
    string revokeReason "boş olabilir"
  }
  Event ||--o{ CertificateTemplate : "eventId · Cascade"
  Event ||--o{ Certificate : "eventId · Cascade"
  User ||--o{ Certificate : "userId · Restrict"
```

Bileşik tekil anahtarlar: `CertificateTemplate(eventId, kind)`.

### 2.11 Sponsor, kaynak ve bütçe

```mermaid
erDiagram
  BudgetCategory {
    string id PK
    string eventId FK
    BudgetKind kind
    string name
    decimal planned
    int sortOrder
  }
  BudgetEntry {
    string id PK
    string eventId FK
    string categoryId FK
    string title
    decimal amount
    datetime occurredAt
    string note "boş olabilir"
    string sponsorId FK "boş olabilir"
    string createdById
    datetime createdAt
  }
  InventoryItem {
    string id PK
    string eventId FK
    InventoryKind kind
    string name
    string code "boş olabilir"
    int quantity
    string note "boş olabilir"
  }
  ResourceAllocation {
    string id PK
    string itemId FK
    string teamId FK
    int quantity
    string note "boş olabilir"
    datetime createdAt
  }
  CateringPlan {
    string id PK
    string eventId FK
    string title
    datetime servedAt
    int headcount
    decimal unitCost
    string menu "boş olabilir"
    string note "boş olabilir"
    CateringStatus status
    datetime createdAt
  }
  OrgTask {
    string id PK
    string eventId FK
    string title
    string description "boş olabilir"
    string assigneeId FK "boş olabilir"
    OrgTaskStatus status
    datetime dueAt "boş olabilir"
    datetime completedAt "boş olabilir"
    string createdById
    datetime createdAt
  }
  Event ||--o{ BudgetCategory : "eventId · Cascade"
  Event ||--o{ BudgetEntry : "eventId · Cascade"
  BudgetCategory ||--o{ BudgetEntry : "categoryId · Restrict"
  Sponsor |o--o{ BudgetEntry : "sponsorId · SetNull"
  Event ||--o{ InventoryItem : "eventId · Cascade"
  InventoryItem ||--o{ ResourceAllocation : "itemId · Cascade"
  Team ||--o{ ResourceAllocation : "teamId · Cascade"
  Event ||--o{ CateringPlan : "eventId · Cascade"
  Event ||--o{ OrgTask : "eventId · Cascade"
  User |o--o{ OrgTask : "assigneeId · SetNull"
```

Bileşik tekil anahtarlar: `BudgetCategory(eventId, kind, name)`, `InventoryItem(eventId, kind, name)`, `ResourceAllocation(itemId, teamId)`.

### 2.12 Sistem

```mermaid
erDiagram
  AuditLog {
    string id PK
    string actorId FK "boş olabilir"
    string action
    string entity
    string entityId "boş olabilir"
    json meta "boş olabilir"
    string ip "boş olabilir"
    datetime createdAt
  }
  SystemSetting {
    string key PK
    json value
    string updatedById "boş olabilir"
    datetime updatedAt
  }
  RateLimit {
    string key PK
    int count
    datetime expiresAt
  }
  User |o--o{ AuditLog : "actorId · SetNull"
```

### Yabancı anahtar kısıtı olmayan kimlik alanları

Aşağıdaki alanlar bir kaydın kimliğini tutar ama bilinçli olarak yabancı anahtar değildir: çoğu "bu işlemi kim
yaptı" bilgisidir ve ilgili kullanıcı silinse/anonimleşse de geçmiş kaydı bozulmamalıdır; bir kısmı da
birden çok türe işaret edebilen gevşek başvurudur.

`Event.resultsFinalizedById`, `Training.durationApprovedById`, `EarningAdjustment.actorId`,
`TrainingMaterial.authorId`, `TrainingQuestion.answeredById`, `AttendanceRecord.markedById`,
`AttendanceChange.actorId`, `TeamGeneration.actorId`, `TeamChange.actorId`, `TeamChange.userId`,
`TeamTask.createdById`, `SupportRequest.handlerId`, `DeadlineExtension.actorId`, `Game.publishedById`,
`GameSubmission.submittedById`, `EmailTemplate.updatedById`, `MediaAlbum.createdById`,
`MediaPost.hiddenById`, `MediaComment.hiddenById`, `MediaReport.resolvedById`, `Certificate.issuedById`,
`Certificate.revokedById`, `BudgetEntry.createdById`, `OrgTask.createdById`, `SystemSetting.updatedById`
(işlemi yapan kullanıcı); `EventTheme.logoFileId`, `EventTheme.coverFileId`, `Sponsor.logoFileId`
(`StoredFile` kaydı — tema kopyalanırken aynı dosya paylaşılabilir); `EmailOutbox.eventId` (etkinlik
silinse de gönderim kaydı kalır); `AuditLog.entityId` (herhangi bir tablonun kaydı);
`TeamMember.eventId` (yukarıdaki normalizasyon notuna bakın).

## 3. Bütünlük kısıtları ve korudukları kurallar

### 3.1 Tekil anahtarlar (mükerrer kaydın veritabanı seviyesinde engellenmesi)

| Kısıt | Koruduğu kural | Kabul testi |
| --- | --- | --- |
| `Application(eventId, userId)` | Bir kişi bir etkinliğe bir kez başvurur | 01 |
| `Application(eventId, studentNo)` | Aynı öğrenci numarasıyla başka hesaptan ikinci başvuru yapılamaz | 01 |
| `Application.transcriptFileId` (tekil) | Bir transkript dosyası tek başvuruya aittir | 06 |
| `User.email`, `User.studentNo` | Hesap ve öğrenci numarası tekildir | — |
| `EventMember(eventId, userId, role)` | Aynı rol aynı kişiye iki kez verilemez; farklı roller verilebilir (çoklu rol) | — |
| `EventTheme(eventId, version)` | Tema sürüm numarası etkinlik içinde tekildir | 20 |
| `Event.slug`, `Game.slug` | Kalıcı adresler tekildir | — |
| `AttendanceRecord(trainingId, userId)` | Bir eğitimde kişi başına tek yoklama kaydı (QR iki kez okutulsa da) | 09 |
| `TrainingInstructor(trainingId, userId)`, `Earning(trainingId, userId)` | Kişi bir eğitime bir kez atanır; eğitim başına tek hakediş | 16 |
| `TrainingRating(trainingId, userId)` | Kişi bir eğitimi bir kez değerlendirir | — |
| `CreativeInput(fieldId, userId)` | Alan başına tek girdi | — |
| `TeamMember(eventId, userId)` | Katılımcı bir etkinlikte yalnızca tek takımdadır | 10 |
| `Team(eventId, name)` | Takım adı etkinlik içinde tekildir | — |
| `Game.teamId` (tekil) | Takım başına tek oyun kaydı | — |
| `GameSubmission(gameId, version)` | Sürüm numaraları çakışmaz (eş zamanlı teslimde de) | 13 |
| `GameSubmission.playToken`, `Game.finalSubmissionId` | Oynatma anahtarı tekildir; bir sürüm tek oyunun kesin sürümüdür | 23 |
| `ApplicationScore(applicationId, criterionId, organizerId)` | Her organizatör kendi satırına puan yazar | 14 |
| `JuryEvaluation(gameId, jurorId)`, `JuryScore(evaluationId, criterionId)` | Her jüri üyesi yalnızca kendi değerlendirmesini yazar | 14 |
| `EvaluationCriterion(eventId, name)`, `JuryCriterion(eventId, name)`, `AwardCategory(eventId, name)` | Kriter ve kategori adları etkinlik içinde tekildir | 15 |
| `Award(categoryId, gameId)`, `GameResult.gameId` | Oyun bir kategoride bir kez ödül alır; oyun başına tek sonuç | — |
| `PublicVote(eventId, userId)` | Hesap başına etkinlikte tek oy | 24 |
| `Notification(userId, dedupeKey)` | Aynı hatırlatma/uyarı aynı kişiye bir kez gider | — |
| `ReminderRule(eventId, kind)`, `EmailTemplate(scope, key)` | Ayar başına tek kayıt | — |
| `MediaLike(postId, userId)` | Kişi başına tek beğeni | — |
| `MediaReport(postId, reporterId)`, `MediaReport(commentId, reporterId)` | Kişi aynı içeriği bir kez bildirir | — |
| `MediaTag(postId, userId)`, `MediaTag(postId, teamId)`, `MediaAlbum(eventId, title)` | Aynı etiket/albüm adı yinelenmez | — |
| `Certificate.number` | Belge numarası tekildir | 22 |
| `Certificate.activeKey` (tekil, boş olabilir) | Kişi/tür/ödül başına **tek geçerli** belge; iptalde alan boşaltılır, böylece yeni numarayla yeniden verilebilir | 22 |
| `CertificateTemplate(eventId, kind)` | Tür başına tek şablon | — |
| `BudgetCategory(eventId, kind, name)`, `InventoryItem(eventId, kind, name)` | Aynı adla ikinci kategori/kaynak açılamaz | — |
| `ResourceAllocation(itemId, teamId)` | Bir kaynak bir takıma tek satırla tahsis edilir (adet güncellenir) | — |
| `Faculty.name`, `Department(facultyId, name)` | Liste adları tekildir | — |
| `AuthToken.tokenHash`, `StoredFile.storedName` | Bağlantı özeti ve diskteki dosya adı tekildir | 05 |

### 3.2 Silme davranışları

| Davranış | Nerede | Gerekçe |
| --- | --- | --- |
| `Restrict` | `Application → Event`, `Application → User`, `Game → Event`, `Game → Team`, `Earning → Training`, `Earning → User`, `StoredFile → User`, `ApplicationScore → User`, `ApplicationNote → User`, `JuryEvaluation → User`, `Certificate → User`, `Announcement → User`, `Department → Faculty`, `AwardCategory → JuryCriterion`, `BudgetEntry → BudgetCategory`, `MediaPost → StoredFile`, `Application → Faculty/Department/StoredFile` | Başvurusu, oyunu, hakedişi ya da belgesi olan kayıt **silinemez**: geçmiş etkinliklerin bütünlüğü korunur. Bu yüzden hesap "silme" işlemi satırı silmez, kişisel alanları anonimleştirir (`src/server/services/account.ts`). |
| `Cascade` | Etkinliğe bağlı yapılandırma ve içerik (`EventMember`, `EventTheme`, `Sponsor`, `FaqItem`, `Training`, `Team`, bütçe tabloları…), kullanıcıya bağlı oturum/bildirim/beğeni | Sahibi olmadan anlamı kalmayan kayıtlar birlikte silinir. Başvurusu ya da oyunu olan etkinlik yine de `Restrict` nedeniyle silinemez. |
| `SetNull` | `Application.decidedById`, `Event.copiedFromId`, `Event.activeThemeId`, `Game.finalSubmissionId`, `JuryEvaluation.submissionId`, `TeamTask.assigneeId`, `OrgTask.assigneeId`, `MediaPost.albumId`, `BudgetEntry.sponsorId`, `AuditLog.actorId` | Başvurulan kayıt silinse de ana kayıt kalır (ör. albüm silinince paylaşımlar silinmez). |

### 3.3 İndeksler

Sorguların süzdüğü ve sıraladığı alanlara göre seçilmiştir:

| İndeks | Hizmet ettiği sorgu |
| --- | --- |
| `Event(status, year)` | Genel etkinlik listesi, arşiv ve yıl süzgeci |
| `Application(eventId, status, category)` | Başvuru listesi, kontenjan sayımı, seçim panosu |
| `Training(eventId, startsAt)` | Takvim görünümü |
| `LoginAttempt(email, createdAt)`, `LoginAttempt(ip, createdAt)` | Başarısız giriş sayımı (hız sınırı) |
| `EmailOutbox(status, createdAt)`, `EmailOutbox(eventId, createdAt)` | Yeniden deneme kuyruğu ve gönderim durumu |
| `AuditLog(entity, entityId)`, `AuditLog(actorId, createdAt)` | Denetim kaydı araması |
| `Notification(userId, readAt)`, `Notification(userId, createdAt)` | Okunmamış sayısı ve bildirim kutusu |
| `MediaPost(eventId, status, visibility, createdAt)` | Galeri ve canlı duvar |
| `JuryEvaluation(eventId, status)`, `GameResult(eventId, rank)` | Jüri ilerlemesi ve sonuç sıralaması |
| `SupportRequest(eventId, status)`, `OrgTask(eventId, status)`, `TeamTask(teamId, status)` | Panolar |
| `BudgetEntry(eventId, occurredAt)`, `CateringPlan(eventId, servedAt)` | Bütçe ve ikram listeleri |
| `RateLimit(expiresAt)` | Süresi dolmuş sayaçların temizliği |

Yabancı anahtar alanlarının çoğunda ayrıca tek sütunlu indeks vardır (`@@index([userId])`, `@@index([eventId])`…).

## 4. Eş zamanlılık kontrol noktaları

Kritik işlemler transaction içinde çalışır; yarış durumuna karşı üç teknik kullanılır.

### 4.1 Satır kilidi (`SELECT … FOR UPDATE` / `FOR SHARE`)

| Kilitlenen satır | Fonksiyon | Önlediği yarış |
| --- | --- | --- |
| `Event` | `decide` — `src/server/services/selection.ts` | Son kontenjan için eş zamanlı iki kabul: ikincisi bekler, güncel sayımı görür, reddedilir (kabul testi 02) |
| `Event` | `applyGeneration` — `src/server/services/teams.ts` | Aynı anda iki takım dağılımının uygulanması |
| `Event` | `saveTheme` — `src/server/services/event-admin.ts` | Tema sürüm numarası çakışması |
| `Event` | `extendDeadline` — `src/server/services/jam.ts` | Süre uzatma ile eş zamanlı değişiklikler |
| `Game` | `submitVersion` — `src/server/services/jam.ts` | Eş zamanlı teslimlerde sürüm numarası çakışması; son tarih kilit altında denetlenir (kabul testi 13) |
| `Event` (`FOR UPDATE`) | jüri kriterleri, değerlendirme kaydı, yeniden açma, kesinleştirme, özel ödül — `lockEvent` (`src/server/services/jury.ts`) | Sonuç kesinleşirken puan/kriter değişmesi |
| `Event` (`FOR SHARE`) | `castVote`, `retractVote` — `src/server/services/jury.ts` | Oylar birbirini bekletmez ama kesinleştirme (`FOR UPDATE`) ile aynı anda çalışamaz |
| `InventoryItem` | `allocate`, `saveItem` — `src/server/services/budget.ts` | Son kaynağın iki takıma birden tahsisi; stok aşılmaz |

### 4.2 Koşullu güncelleme ("hâlâ eski durumdaysa değiştir")

`updateMany({ where: { id, <beklenen durum> } })` çağrısı etkilenen satır sayısını döndürür; sıfırsa başka bir
istek önce davranmıştır.

| Fonksiyon | Koşul | Sonuç |
| --- | --- | --- |
| `consumeToken` — `src/server/services/credentials.ts` | `usedAt: null` | Tek kullanımlık bağlantı eş zamanlı iki istekte de yalnızca bir kez tüketilir (kabul testi 05) |
| `respondInvitation` — `selection.ts` | `status: "ACCEPTED"` | Davet yalnızca bir kez yanıtlanır |
| `approveDuration`, `advanceEarning` — `training.ts` | `durationApprovedAt: null`, beklenen ödeme durumu | Süre bir kez onaylanır; ödeme adımları sırayla ilerler |
| `revokeCertificate` — `certificates.ts` | `revokedAt: null` | Belge bir kez iptal edilir |
| `dispatchAnnouncement` — `announcements.ts` | `dispatchedAt: null` | Planlı duyuru bir kez dağıtılır (zamanlayıcı iki yerde çalışsa da) |
| `announceResults` — `reminders.ts` | `resultsNotifiedAt: null` | Sonuç duyurusu bir kez gönderilir |

### 4.3 Tekil kısıt + `ON CONFLICT` / `skipDuplicates`

| Yer | Teknik | Sonuç |
| --- | --- | --- |
| `castVote` — `jury.ts` | `INSERT … ON CONFLICT (eventId, userId) DO UPDATE` | Eş zamanlı oylarda mükerrer satır oluşmaz; ikinci oy "oy değiştirme"dir (kabul testi 24) |
| `rateLimit` — `src/lib/rate-limit.ts` | `INSERT … ON CONFLICT (key) DO UPDATE SET count = count + 1 RETURNING count` | Sayaç atomik artar; birden çok sunucuda da doğru sayar |
| `notify` — `notifications.ts` | `createManyAndReturn({ skipDuplicates })` + `Notification(userId, dedupeKey)` | Aynı bildirim iki kez oluşmaz; e-posta yalnızca gerçekten yeni oluşanlara gider |
| belge verme — `certificates.ts` | `skipDuplicates` + `Certificate.activeKey` | Eş zamanlı isteklerde kişi başına tek geçerli belge |
| `addDefaultCategories` — `budget.ts` | `skipDuplicates` | Varsayılan kategoriler bir kez eklenir |
| yoklama, beğeni, başvuru | Tekil kısıt ihlali (`P2002`) yakalanıp anlaşılır hataya çevrilir | Mükerrer kayıt veritabanında reddedilir (kabul testleri 01, 09) |

> Yerelde `npx prisma dev` tek bağlantı kabul ettiği için eş zamanlılık testlerinde istekler sıraya girer;
> kilitlerin gerçek paralel bağlantılarla sınanması için testler üretim benzeri bir PostgreSQL'e (Neon)
> karşı da koşulmalıdır.

## 5. Migrasyonlar

Şema değişiklikleri `prisma/migrations/` altında sıralı SQL dosyalarıdır (12 migrasyon); yeni ortamda
`npx prisma migrate deploy` ile uygulanır. Örnek veri `npm run db:seed` ile yüklenir; tamamı sentetiktir.
