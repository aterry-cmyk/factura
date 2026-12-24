package com.loroai.app.kit

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountBalance
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.ArrowForward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.AttachMoney
import androidx.compose.material.icons.rounded.Badge
import androidx.compose.material.icons.rounded.Block
import androidx.compose.material.icons.rounded.Business
import androidx.compose.material.icons.rounded.Cake
import androidx.compose.material.icons.rounded.Calculate
import androidx.compose.material.icons.rounded.CalendarToday
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Chat
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Construction
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Email
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.Gavel
import androidx.compose.material.icons.rounded.HelpOutline
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Keyboard
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Logout
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MicOff
import androidx.compose.material.icons.rounded.MoreHoriz
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.OpenInNew
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.Payments
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.PictureAsPdf
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Public
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.Receipt
import androidx.compose.material.icons.rounded.RecordVoiceOver
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.RequestQuote
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Sell
import androidx.compose.material.icons.rounded.Send
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Sms
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material.icons.rounded.Storefront
import androidx.compose.material.icons.rounded.SupportAgent
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material.icons.rounded.Undo
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Forum
import androidx.compose.material.icons.outlined.GridView
import androidx.compose.material.icons.outlined.Construction
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Dp

/**
 * Every icon the app uses, by what it means. Screens use these names only (never `Icons.…`
 * directly), so one icon always means one thing. Need one that isn't here? Add it here.
 */
@Suppress("DEPRECATION")
object LoroIcon {
  val Back: ImageVector get() = Icons.Rounded.ArrowBack
  val Forward: ImageVector get() = Icons.Rounded.ArrowForward
  val Up: ImageVector get() = Icons.Rounded.ArrowUpward
  val Close: ImageVector get() = Icons.Rounded.Close
  val Check: ImageVector get() = Icons.Rounded.Check
  val CheckCircle: ImageVector get() = Icons.Rounded.CheckCircle
  val Circle: ImageVector get() = Icons.Rounded.RadioButtonUnchecked
  val Add: ImageVector get() = Icons.Rounded.Add
  val Remove: ImageVector get() = Icons.Rounded.Remove
  val Delete: ImageVector get() = Icons.Rounded.Delete
  val Edit: ImageVector get() = Icons.Rounded.Edit
  val Mic: ImageVector get() = Icons.Rounded.Mic
  val MicOff: ImageVector get() = Icons.Rounded.MicOff
  val Stop: ImageVector get() = Icons.Rounded.Stop
  val Play: ImageVector get() = Icons.Rounded.PlayArrow
  val Pause: ImageVector get() = Icons.Rounded.Pause
  val Send: ImageVector get() = Icons.Rounded.Send
  val Search: ImageVector get() = Icons.Rounded.Search
  val Settings: ImageVector get() = Icons.Rounded.Settings
  val Tune: ImageVector get() = Icons.Rounded.Tune
  val Person: ImageVector get() = Icons.Rounded.Person
  val People: ImageVector get() = Icons.Rounded.Group
  val Phone: ImageVector get() = Icons.Rounded.Phone
  val Email: ImageVector get() = Icons.Rounded.Email
  val Sms: ImageVector get() = Icons.Rounded.Sms
  val Chat: ImageVector get() = Icons.Rounded.Chat
  val Forum: ImageVector get() = Icons.Rounded.Forum
  val ForumOutline: ImageVector get() = Icons.Outlined.Forum
  val Document: ImageVector get() = Icons.Rounded.Description
  val DocumentOutline: ImageVector get() = Icons.Outlined.Description
  val Receipt: ImageVector get() = Icons.Rounded.Receipt
  val Estimate: ImageVector get() = Icons.Rounded.RequestQuote
  val Hammer: ImageVector get() = Icons.Rounded.Construction
  val HammerOutline: ImageVector get() = Icons.Outlined.Construction
  val Grid: ImageVector get() = Icons.Rounded.GridView
  val GridOutline: ImageVector get() = Icons.Outlined.GridView
  val Home: ImageVector get() = Icons.Rounded.Home
  val More: ImageVector get() = Icons.Rounded.MoreHoriz
  val Eye: ImageVector get() = Icons.Rounded.Visibility
  val EyeOff: ImageVector get() = Icons.Rounded.VisibilityOff
  val Language: ImageVector get() = Icons.Rounded.Language
  val Globe: ImageVector get() = Icons.Rounded.Public
  val Camera: ImageVector get() = Icons.Rounded.CameraAlt
  val Image: ImageVector get() = Icons.Rounded.Image
  val Share: ImageVector get() = Icons.Rounded.Share
  val Link: ImageVector get() = Icons.Rounded.Link
  val Copy: ImageVector get() = Icons.Rounded.ContentCopy
  val Pdf: ImageVector get() = Icons.Rounded.PictureAsPdf
  val Download: ImageVector get() = Icons.Rounded.Download
  val OpenOutside: ImageVector get() = Icons.Rounded.OpenInNew
  val Bell: ImageVector get() = Icons.Rounded.Notifications
  val Lock: ImageVector get() = Icons.Rounded.Lock
  val SignOut: ImageVector get() = Icons.Rounded.Logout
  val Help: ImageVector get() = Icons.Rounded.HelpOutline
  val Support: ImageVector get() = Icons.Rounded.SupportAgent
  val Terms: ImageVector get() = Icons.Rounded.Gavel
  val Info: ImageVector get() = Icons.Rounded.Info
  val Warning: ImageVector get() = Icons.Rounded.Warning
  val Error: ImageVector get() = Icons.Rounded.Error
  val Star: ImageVector get() = Icons.Rounded.Star
  val Money: ImageVector get() = Icons.Rounded.Payments
  val Dollar: ImageVector get() = Icons.Rounded.AttachMoney
  val Card: ImageVector get() = Icons.Rounded.CreditCard
  val Bank: ImageVector get() = Icons.Rounded.AccountBalance
  val Calendar: ImageVector get() = Icons.Rounded.CalendarToday
  val Clock: ImageVector get() = Icons.Rounded.Schedule
  val History: ImageVector get() = Icons.Rounded.History
  val Refresh: ImageVector get() = Icons.Rounded.Refresh
  val ChevronRight: ImageVector get() = Icons.Rounded.ChevronRight
  val ExpandMore: ImageVector get() = Icons.Rounded.ExpandMore
  val ExpandLess: ImageVector get() = Icons.Rounded.ExpandLess
  val Keyboard: ImageVector get() = Icons.Rounded.Keyboard
  val Speaker: ImageVector get() = Icons.Rounded.VolumeUp
  val Voice: ImageVector get() = Icons.Rounded.RecordVoiceOver
  val Store: ImageVector get() = Icons.Rounded.Storefront
  val Business: ImageVector get() = Icons.Rounded.Business
  val Calculator: ImageVector get() = Icons.Rounded.Calculate
  val PriceTag: ImageVector get() = Icons.Rounded.Sell
  val Undo: ImageVector get() = Icons.Rounded.Undo
  val Block: ImageVector get() = Icons.Rounded.Block
  val Cake: ImageVector get() = Icons.Rounded.Cake
  val Badge: ImageVector get() = Icons.Rounded.Badge
  val Pin: ImageVector get() = Icons.Rounded.LocationOn
}

/** One icon, at Loro's icon size unless told otherwise. `label` is read aloud; null when it only decorates. */
@Composable
fun LoroGlyph(icon: ImageVector, tint: Color = Palette.ink, size: Dp = Sizes.icon, label: String? = null, modifier: Modifier = Modifier) {
  Icon(imageVector = icon, contentDescription = label, tint = tint, modifier = modifier.size(size))
}
