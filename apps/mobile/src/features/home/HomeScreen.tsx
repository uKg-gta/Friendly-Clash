import {useState} from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {Avatar,Button,Card,Chip,Screen,Sheet,Toast} from '@/components';
import {colors,spacing,typography} from '@/theme';
import {confirmFeedback} from '@/lib/haptics';
export default function HomeScreen(){
 const [sheetOpen,setSheetOpen]=useState(false);const [toast,setToast]=useState<string|null>(null);
 return <Screen>
 <View style={styles.top}><View><Text style={styles.eyebrow}>FRIENDLY CLASH</Text><Text style={styles.heading}>Good evening, Umang</Text><Text style={styles.sub}>Your people. Your games. Your moment.</Text></View><Avatar initials="U" size={52}/></View>
 <Card style={styles.hero}><View style={styles.heroTop}><Chip label="YOUR NEXT MOVE" selected/><Text style={styles.live}>● READY</Text></View>
 <Text style={styles.heroTitle}>Game night{'
'}starts here.</Text><Text style={styles.heroBody}>Bring your friends together for a quick clash.</Text>
 <Button onPress={()=>setSheetOpen(true)}>Create a room</Button><View style={styles.orbit}/></Card>
 <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>Pick your game</Text><Text style={styles.muted}>Coming up</Text></View>
 <View style={styles.gameRow}><Card style={styles.gameCard}><Text style={styles.emoji}>🎲</Text><Text style={styles.gameTitle}>Ludo</Text><Text style={styles.muted}>Classic • 2–4 players</Text><Text style={styles.ready}>READY TO PLAY</Text></Card>
 <Card style={styles.gameCard}><Text style={styles.emoji}>🃏</Text><Text style={styles.gameTitle}>UNO</Text><Text style={styles.muted}>Coming soon</Text><Text style={styles.coming}>IN THE WORKS</Text></Card></View>
 <Card style={styles.friends}><View><Text style={styles.sectionTitle}>Your circle</Text><Text style={styles.muted}>Friends and invites live here.</Text></View><View style={styles.avatars}><Avatar initials="A" size={36} online/><Avatar initials="R" size={36}/><Avatar initials="S" size={36}/></View></Card>
 <Sheet visible={sheetOpen} title="Create a room" onClose={()=>setSheetOpen(false)}><Text style={styles.sheetCopy}>Private rooms and multiplayer invites are coming in a later phase.</Text><Button onPress={()=>{setSheetOpen(false);setToast('Room creation arrives in Phase 6.');void confirmFeedback();}}>Got it</Button></Sheet>
 <Toast message={toast} onHide={()=>setToast(null)}/>
 </Screen>;
}
const styles=StyleSheet.create({
 top:{flexDirection:'row',justifyContent:'space-between',alignItems:'center'},eyebrow:{color:colors.gold,fontSize:11,fontWeight:'800',letterSpacing:2},
 heading:{color:colors.text,fontSize:typography.size.heading,fontWeight:'800',marginTop:8},sub:{color:colors.textMuted,fontSize:typography.size.sm,marginTop:6},
 hero:{backgroundColor:colors.surfaceRaised,overflow:'hidden',gap:spacing[3]},heroTop:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 live:{color:colors.success,fontSize:11,fontWeight:'800',letterSpacing:1},heroTitle:{color:colors.text,fontSize:34,lineHeight:39,fontWeight:'800',marginTop:8},
 heroBody:{color:colors.textMuted,fontSize:typography.size.body,maxWidth:250,marginBottom:8},
 orbit:{position:'absolute',width:160,height:160,borderRadius:80,borderWidth:1,borderColor:'rgba(242,193,78,0.22)',right:-72,top:54},
 sectionHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},sectionTitle:{color:colors.text,fontSize:typography.size.title,fontWeight:'800'},
 muted:{color:colors.textMuted,fontSize:typography.size.xs},gameRow:{flexDirection:'row',gap:spacing[3]},gameCard:{flex:1,minHeight:160,gap:8},
 emoji:{fontSize:28},gameTitle:{color:colors.text,fontSize:typography.size.title,fontWeight:'800'},ready:{color:colors.success,fontSize:10,fontWeight:'800',letterSpacing:1,marginTop:4},
 coming:{color:colors.gold,fontSize:10,fontWeight:'800',letterSpacing:1,marginTop:4},friends:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 avatars:{flexDirection:'row',gap:6},sheetCopy:{color:colors.textMuted,fontSize:typography.size.body,lineHeight:24}
});