//STRING wgs_data , wgtin , wexpiray_date , wbatch_no , wserial_no
//setnull(wgtin)
//setnull(wexpiray_date)
//setnull(wserial_no) 
//setnull(wbatch_no)  
//wgs_data = "010541506200149321132865936617<gs>1723053110et4818"
//IF read_qr_barcode_string(wgs_data , wgtin , wexpiray_date , wbatch_no , wserial_no) < 0 THEN 
//	HALT CLOSE 
//END IF


/* 
CLEAN FROM INPUT
setnull(wgtin)
setnull(wexpiray_date)
setnull(wserial_no) 
setnull(wbatch_no) 
*/
string  xn , xns  , wproduct_date //,qa ,qb , WAG
INTEGER wsepartor_len , wexpir_date_len = 6 , wgtin_LEN = 14 , wserial_LEN = 20 , wbatch_LEN = 20 , wgs_data_LEN = 0 , WPOS_COL = 0 , wproduct_date_len = 6


//xn =  ('<GS>') // 60
//xns =  ('<gs>') // 60
xn = char(29)
xns = char(29)
//wsepartor_len = len('<GS>')
wsepartor_len = len(xn)

DO WHILE LEN(TRIM(wgs_data)) <> 0  
	wgs_data_LEN = LEN(TRIM(wgs_data))
	IF mid((wgs_data),1, 2) = '01' THEN  // GTIN
		IF wgs_data_LEN  >= wgtin_LEN  + 2 THEN 
			wgtin = MID(wgs_data,3, wgtin_LEN )
//			wgs_data = LEFT(wgs_data, (wgs_data_LEN - 2))
			wgs_data = Right(wgs_data, (wgs_data_LEN - wgtin_LEN - 2))
		ELSE
			wgtin = ""
			wgs_data = ""
			RETURN -1
		END IF
	
	ELSEIF mid((wgs_data),1, 2) = '17' THEN // EXPIRY DATE
		IF wgs_data_LEN  >= wexpir_date_len + 2 THEN 
			wexpiray_date= MID(wgs_data,3, wexpir_date_len )
			wgs_data = Right(wgs_data, (wgs_data_LEN - wexpir_date_len - 2))
		ELSE
			wexpiray_date= ""
			wgs_data = ""
			RETURN -1
		END IF
	
	ELSEIF mid((wgs_data),1, 2) = '11' THEN // PRODUCT DATE
		IF wgs_data_LEN  >= wproduct_date_len + 2 THEN 
			wproduct_date= MID(wgs_data,3, wproduct_date_len )
			wgs_data = Right(wgs_data, (wgs_data_LEN - wproduct_date_len - 2))
		ELSE
			wproduct_date= ""
			wgs_data = ""
			RETURN -1
		END IF
	
	ELSEIF mid((wgs_data),1, 2) = '21' THEN // SERIAL No 
		WPOS_COL = Pos(wgs_data, xn )
		IF WPOS_COL = 0 THEN   // SMALL SEPRATOR 
			WPOS_COL = Pos(wgs_data, xnS )
		END IF	
		IF WPOS_COL = 0 AND wgs_data_LEN  <= wserial_LEN + 2 THEN 
			wserial_no = Right(wgs_data, ( wgs_data_LEN - 2))
			wgs_data = ""
		ELSE
//			WPOS_COL = Pos(wgs_data, xn )
//			IF WPOS_COL = 0 THEN   // SMALL SEPRATOR 
//				WPOS_COL = Pos(wgs_data, xnS )
//			END IF	
			IF WPOS_COL = 0 OR WPOS_COL > wserial_LEN + 2 THEN  // NO END OF FIELD INDEICATOR FOUND THIS MEENS THIS FIELD IS COMPLETE LENGHTH
				wserial_no = MID(wgs_data,3, wserial_LEN )
//				wgs_data = Right(wgs_data, (wgs_data_LEN - wserial_LEN - 2))
				wgs_data = Right(wgs_data, wgs_data_LEN - ((WPOS_COL + wsepartor_len) - 1))
			ELSE
				wserial_no = MID(wgs_data,3, (WPOS_COL - 3))
				wgs_data = Right(wgs_data, wgs_data_LEN - ((WPOS_COL + wsepartor_len) - 1))
			END IF 
		END IF
	
	ELSEIF mid((wgs_data),1, 2) = '10' THEN // batch_no  
		WPOS_COL = Pos(wgs_data, xn )
		IF WPOS_COL = 0 THEN   // SMALL SEPRATOR 
			WPOS_COL = Pos(wgs_data, xnS )
		END IF	
		IF WPOS_COL = 0 AND wgs_data_LEN  <= wbatch_LEN + 2 THEN 
			wbatch_no = Right(wgs_data, ( wgs_data_LEN - 2))
			wgs_data = ""
		ELSE
//			WPOS_COL = Pos(wgs_data, xn )
//			IF WPOS_COL = 0 THEN   // SMALL SEPRATOR 
//				WPOS_COL = Pos(wgs_data, xnS )
//			END IF	
			IF WPOS_COL = 0 OR WPOS_COL > wserial_LEN + 2 THEN  // NO END OF FIELD INDEICATOR FOUND THIS MEENS THIS FIELD IS COMPLETE LENGHTH
				wbatch_no = MID(wgs_data,3, wserial_LEN )
//				wgs_data = Right(wgs_data, (wgs_data_LEN - wserial_LEN - 2))
				wgs_data = Right(wgs_data, wgs_data_LEN - ((WPOS_COL + wsepartor_len) - 1))
			ELSE
				wbatch_no = MID(wgs_data,3, (WPOS_COL - 3))
				wgs_data = Right(wgs_data, wgs_data_LEN - ((WPOS_COL + wsepartor_len) - 1))
			END IF 
		END IF
	ELSE
		wgs_data = ""
		RETURN -1
	END IF
LOOP

RETURN 0

