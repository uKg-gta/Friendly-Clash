import {Pressable,StyleSheet,Text,ViewStyle} from 'react-native';
import {colors,radii,spacing,typography} from '@/theme';
import {tapFeedback} from '@/lib/haptics';
type Props={children:string;onPress?:()=>void;variant?:'primary'|'secondary'|'ghost';disabled?:boolean;style?:ViewStyle};
export function Button({children,onPress,variant='primary',disabled=false,style}:Props){
 const bg=variant==='primary'?colors.gold:variant==='secondary'?colors.surfaceRaised:'transparent';
 const fg=variant==='primary'?colors.background:colors.text;
 return <Pressable accessibilityRole="button" accessibilityLabel={children} disabled={disabled} onPress={()=>{void tapFeedback();onPress?.();}}
 style={({pressed})=>[styles.base,{backgroundColor:bg,opacity:disabled?0.45:pressed?0.82:1},variant==='ghost'&&styles.ghost,style]}>
 <Text style={[styles.label,{color:fg}]}>{children}</Text></Pressable>;
}
const styles=StyleSheet.create({base:{minHeight:48,paddingHorizontal:spacing[4],borderRadius:radii.control,alignItems:'center',justifyContent:'center'},ghost:{borderWidth:1,borderColor:colors.border},label:{fontSize:typography.size.body,fontWeight:'800'}});